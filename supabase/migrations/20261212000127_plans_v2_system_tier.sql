-- Phase 02 of the owner's master plan: the four official plans and their limits (R5.1–R5.10, conflicts C-02, C-03).
--   Ehlaqly System   «سيستم»     EGP 150 / month   5 staff, 5 chairs, NO platform bookings, hidden from customers,
--                                                    no referral rewards, no public launch offer (admin deals only)
--   Ehlaqly Basic    «الأساسي»   EGP 500           platform visibility, manual accept, 500 accepted requests / month
--   Ehlaqly Pro      «الاحترافي» EGP 1,000         15 staff, 15 chairs, 2,000 accepted requests / month
--   Ehlaqly Business «بيزنس»     EGP 5,000         50 staff, 50 chairs (per branch), unlimited requests
-- The plan keys stay (start = Basic, pro = Pro, chain = Business): subscriptions and old invoices keep pointing at
-- them. Existing prices are NOT overwritten (the admin may have set them in «أسعار الباقات»); only the new System row
-- gets its price. Every limit and switch lives in the plans table, so the admin changes them without code.
-- The rules are enforced in the database (central entitlements), not only by hiding buttons:
--   * shop_listed(shop): false for a plan without public listing → not in nearby_shops, the shop page is a preview,
--     and shop_bookable() is false, so book() refuses platform bookings.
--   * chairs: a trigger refuses a chair or a linked worker beyond the plan's max_chairs / max_staff (hint plan_limit).
--   * referral rewards (customer QR credits and the shop-to-shop free month) skip a plan without referral rewards.
--   * shop_choose_tier: System can't be picked on the free trial (no public free offer); it is bought.

-- ============================================================ plan columns and rows
alter table plans add column if not exists name_en text;
alter table plans add column if not exists icon text;
alter table plans add column if not exists max_staff int check (max_staff is null or max_staff between 0 and 10000);
alter table plans add column if not exists max_chairs int check (max_chairs is null or max_chairs between 1 and 10000);
alter table plans add column if not exists public_listing boolean not null default true;
alter table plans add column if not exists referral_rewards boolean not null default true;
alter table plans add column if not exists public_offer boolean not null default true;

insert into plans (key, name, usd, monthly_tickets, sort, tier, mode, active, discount_pct)
values ('system', 'سيستم', 3, null, 0, 2, 'system', true, 0)
on conflict (key) do nothing;

update plans set name = 'سيستم', name_en = 'Ehlaqly System', icon = 'monitor', sort = 0, tier = 2, mode = 'system',
  max_staff = 5, max_chairs = 5, public_listing = false, referral_rewards = false, public_offer = false, discount_pct = 0
  where key = 'system';
update plans set name = 'الأساسي', name_en = 'Ehlaqly Basic', icon = 'store', sort = 1, monthly_tickets = 500,
  max_staff = null, max_chairs = null where key = 'start';
update plans set name = 'الاحترافي', name_en = 'Ehlaqly Pro', icon = 'rocket', sort = 2, monthly_tickets = 2000,
  max_staff = 15, max_chairs = 15 where key = 'pro';
update plans set name = 'بيزنس', name_en = 'Ehlaqly Business', icon = 'building', sort = 3, monthly_tickets = null,
  max_staff = 50, max_chairs = 50 where key = 'chain';

-- ============================================================ entitlement helpers
/** The shop's plan row (a shop with no subscription is on Basic, like sub_state's default). */
create or replace function shop_plan(p_shop uuid) returns plans
language sql stable security definer set search_path = public as $$
  select coalesce((select p from subscriptions s join plans p on p.key = s.plan where s.shop_id = p_shop),
                  (select p from plans p where p.key = 'start'))
$$;

/** Customers can find and book this shop's plan (false for System). */
create or replace function shop_listed(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (shop_plan(p_shop)).public_listing
$$;

/** Bookable on the platform: verified, subscribed, and on a plan customers can see. */
create or replace function shop_bookable(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shops where id = p_shop and is_verified) and sub_state(p_shop) in ('trial', 'active', 'grace')
    and shop_listed(p_shop)
$$;

-- ============================================================ customers never see a shop on an unlisted plan
-- live version: 20261128000000_admin_tools; adds shop_listed()
create or replace function nearby_shops(p_lat double precision, p_lng double precision, p_radius_km double precision default 5)
returns table (id uuid, slug text, name text, area text, lat double precision, lng double precision, distance_km double precision,
               rating_avg numeric, rating_count int, is_open boolean, queue_len int, free_chairs int, chairs int,
               photo text, offer text, hours text, min_price int, google_place_id text, everywhere boolean, badge boolean)
language sql stable security definer set search_path = public as $$
  with box as (
    select least(greatest(p_radius_km, 0.5), 30) / 111.0 as dlat,
           least(greatest(p_radius_km, 0.5), 30) / (111.0 * greatest(cos(radians(p_lat)), 0.01)) as dlng
  )
  select s.id, s.slug, s.name, s.area, s.lat, s.lng,
    round((6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
      + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))))::numeric, 2)::double precision as distance_km,
    s.rating_avg, s.rating_count, s.is_open, s.queue_len, s.free_chairs,
    (select count(*)::int from chairs c where c.shop_id = s.id and c.status <> 'off'),
    s.photos[1], s.offer, s.hours,
    (select min(svc_price(s, ss.key)) from shop_services ss where ss.shop_id = s.id),
    s.google_place_id, s.everywhere, s.badge
  from shops s, box
  where s.is_verified and shop_listed(s.id)
    and sub_state(s.id) in ('trial', 'active', 'grace')
    and (s.everywhere or (s.lat between p_lat - box.dlat and p_lat + box.dlat
                          and s.lng between p_lng - box.dlng and p_lng + box.dlng))
  order by s.everywhere desc, distance_km
  limit 100;
$$;

-- live version: 20261212000113_easy_barber_signup; an unlisted plan's page is only the owner's preview
create or replace function shop_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'hours', s.hours, 'offer', s.offer,
    'photos', to_jsonb(s.photos), 'rating_avg', s.rating_avg, 'rating_count', s.rating_count, 'is_open', s.is_open,
    'grace_minutes', s.grace_minutes, 'loyalty10', s.loyalty10, 'google_place_id', s.google_place_id, 'badge', s.badge,
    'bookable', shop_bookable(s.id), 'mode', shop_mode(s.id), 'home_service', s.home_service, 'chairs_count', (select count(*) from chairs where shop_id = s.id),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', coalesce(ss.display_name, c.name), 'duration_min', svc_minutes(s.id, c.key),
                                                              'price', svc_price(s, c.key)) order by c.sort)
                          from service_catalog c left join shop_services ss on ss.shop_id = s.id and ss.key = c.key
                          where svc_offered(s.id, c.key)), '[]'::jsonb),
    'chairs', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'barber', ch.barber_name, 'status', ch.status) order by ch.position)
                        from chairs ch where ch.shop_id = s.id), '[]'::jsonb),
    -- true when customers can't see this shop yet: the page is the owner's preview
    'preview', not (s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace') and shop_listed(s.id)),
    'queue_len', s.queue_len, 'free_chairs', s.free_chairs,
    'pay', (select jsonb_build_object('vodafone', p.vodafone is not null, 'instapay', p.instapay is not null, 'card', p.card_pos or p.gateway_ready)
            from shop_pay_settings p where p.shop_id = s.id))
  from shops s
  where s.slug = p_slug and s.deleted_at is null
    and ((s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace') and shop_listed(s.id)) or is_shop_staff(s.id))
$$;

-- ============================================================ chairs and staff within the plan
/** A new chair, or a worker linked to a chair, must fit the plan (max_chairs / max_staff; null = no limit). */
create or replace function chairs_plan_limits() returns trigger
language plpgsql security definer set search_path = public as $$
declare pl plans := shop_plan(new.shop_id); n int;
begin
  if tg_op = 'INSERT' and pl.max_chairs is not null then
    select count(*) into n from chairs where shop_id = new.shop_id;
    if n >= pl.max_chairs then
      raise exception '%', format('باقة «%s» فيها %s كرسي بس. رقّي الباقة عشان تزوّد.', pl.name, pl.max_chairs)
        using errcode = 'P0001', hint = 'plan_limit';
    end if;
  end if;
  if new.profile_id is not null and pl.max_staff is not null
     and (tg_op = 'INSERT' or old.profile_id is distinct from new.profile_id) then
    select count(*) into n from chairs where shop_id = new.shop_id and profile_id is not null and id <> new.id;
    if n >= pl.max_staff then
      raise exception '%', format('باقة «%s» فيها %s عامل بس. رقّي الباقة عشان تضيف عمال.', pl.name, pl.max_staff)
        using errcode = 'P0001', hint = 'plan_limit';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists chairs_plan_limits on chairs;
create trigger chairs_plan_limits before insert or update of profile_id on chairs
  for each row execute function chairs_plan_limits();

-- ============================================================ no referral rewards on a plan without them (System)
create or replace function referral_available(p_shop uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when not (shop_plan(p_shop)).referral_rewards then 0 else
    greatest(0, referral_qualified(p_shop)
      - coalesce((select sum(ref_credits) from invoices where shop_id = p_shop and status in ('pending', 'paid')), 0))::int end
$$;

-- live version: 20261126000000_shop_growth; each shop gets its month only if its plan has referral rewards
create or replace function referral_reward() returns trigger
language plpgsql security definer set search_path = public as $$
declare me shops; mine boolean; theirs boolean;
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    select * into me from shops where id = new.shop_id;
    if me.referred_by is not null and me.referral_rewarded_at is null then
      update shops set referral_rewarded_at = now() where id = me.id;
      mine := (shop_plan(me.id)).referral_rewards;
      theirs := (shop_plan(me.referred_by)).referral_rewards;
      update subscriptions set period_end = period_end + interval '1 month', updated_at = now()
        where status = 'active' and period_end is not null
          and ((shop_id = me.id and mine) or (shop_id = me.referred_by and theirs));
      if theirs then
        update subscriptions set trial_ends_at = greatest(trial_ends_at, now()) + interval '1 month', updated_at = now()
          where shop_id = me.referred_by and status = 'trial';
        perform notify_user((select owner_id from shops where id = me.referred_by), me.referred_by, 'ok', 'كسبت شهر ببلاش',
          format('%s اشترك بكود الدعوة بتاعك. اتضافلك شهر ببلاش.', me.name));
      end if;
      if mine then
        perform notify_user(me.owner_id, me.id, 'ok', 'كسبت شهر ببلاش', 'عشان اشتركت بكود دعوة، اتضافلك شهر ببلاش.');
      end if;
    end if;
  end if;
  return new;
end $$;

-- ============================================================ System isn't part of the free trial
-- live version: 20261118000000_tiers
create or replace function shop_choose_tier(p_shop uuid, p_plan text) returns void
language plpgsql security definer set search_path = public as $$
declare pl plans;
begin
  perform require_owner(p_shop);
  select * into pl from plans where key = p_plan and active;
  if pl.key is null then raise exception 'الفئة دي مش موجودة.' using errcode = 'P0001'; end if;
  if not exists (select 1 from subscriptions where shop_id = p_shop and status = 'trial') then
    raise exception 'غيّر الفئة من «الاشتراك» عشان تدفع الفرق.' using errcode = 'P0001';
  end if;
  if not pl.public_offer then
    raise exception '%', format('باقة «%s» مش ضمن التجربة المجانية. اشترك فيها من «الاشتراك».', pl.name)
      using errcode = 'P0001', hint = 'plan_limit';
  end if;
  update subscriptions set plan = pl.key, updated_at = now() where shop_id = p_shop;
  update shops set auto_advance = (pl.mode = 'system'), auto_accept = case when pl.mode = 'simple' then false else auto_accept end
    where id = p_shop;
end $$;

-- ============================================================ what the screens read
-- live version: 20261125000000_launch_pricing; adds the English name, icon, limits and switches
create or replace function plans_public(p_shop uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'name_en', p.name_en, 'icon', p.icon,
           'tier', p.tier, 'mode', p.mode, 'monthly_tickets', p.monthly_tickets,
           'max_staff', p.max_staff, 'max_chairs', p.max_chairs,
           'public_listing', p.public_listing, 'public_offer', p.public_offer, 'referral_rewards', p.referral_rewards,
           'month', case when p_shop is not null and is_shop_owner(p_shop) then plan_quote_for(p_shop, p.key, 'month') else plan_quote(p.key, 'month') end,
           'year', plan_quote(p.key, 'year')) order by p.sort), '[]'::jsonb)
  from plans p where p.active
$$;

-- live version: 20261208000000_admin_plan_prices; adds the staff and chair limits
create or replace function admin_plans() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'tier', p.tier, 'active', p.active,
            'egp_month', (plan_quote(p.key, 'month')->>'egp')::int, 'egp_per_usd', (plan_quote(p.key, 'month')->>'egp_per_usd')::numeric,
            'monthly_tickets', p.monthly_tickets, 'discount_pct', p.discount_pct,
            'max_staff', p.max_staff, 'max_chairs', p.max_chairs) order by p.sort), '[]'::jsonb)
          from plans p where p.active);
end $$;

/** Admin: a plan's staff and chair limits (null = no limit). Shops already above a new limit keep what they have. */
create or replace function admin_set_plan_limits(p_plan text, p_max_staff int, p_max_chairs int) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if not exists (select 1 from plans where key = p_plan and active) then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001'; end if;
  if p_max_staff is not null and p_max_staff not between 0 and 10000 then raise exception 'عدد العمال مش مظبوط.' using errcode = 'P0001'; end if;
  if p_max_chairs is not null and p_max_chairs not between 1 and 10000 then raise exception 'عدد الكراسي مش مظبوط.' using errcode = 'P0001'; end if;
  update plans set max_staff = p_max_staff, max_chairs = p_max_chairs where key = p_plan;
  return (select x from jsonb_array_elements(admin_plans()) x where x->>'key' = p_plan);
end $$;

-- ============================================================ grants
do $$
declare f text;
begin
  -- internal: triggers and helpers the RPCs call
  foreach f in array array['chairs_plan_limits()', 'referral_reward()', 'shop_plan(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  -- admin only (checked inside), signed-in callers
  revoke all on function admin_set_plan_limits(text, int, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function admin_set_plan_limits(text, int, int) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function admin_set_plan_limits(text, int, int) to authenticated; end if;
end $$;
