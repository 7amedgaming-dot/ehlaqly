-- The management deletes a barber's or a shop owner's account from the dashboard (barbers can't delete their own,
-- see 20261207000000_customer_self_delete.sql). Nothing is physically removed: the shop's history, its cashier
-- invoices (receipts) and احلقلي's paid plan invoices stay, so every report and the payment history stay right.
--
-- For every shop the person OWNS («closing» it):
--   * live bookings (requested / booked / queued / called / serving) are cancelled and each customer is told;
--   * home-visit offers are withdrawn; a home visit booked with the shop is cancelled and the customer is told;
--   * an unpaid plan invoice is voided (paid ones stay); the subscription ends; nothing renews;
--   * the shop is hidden for good: not verified, closed, invite code replaced, photos and Google place cleared,
--     shops.deleted_at set. A trigger refuses to show it to customers again, and the owner/staff checks
--     (is_shop_owner, is_shop_staff) ignore a deleted shop, so an old login token can't change it either;
--   * its barbers' accounts are unlinked from the chairs (their accounts stay) and told.
-- Where the person only WORKS (a chair in someone else's shop): the chair is unlinked (it keeps the name the
-- owner typed), their profile photo and bio go, the owner is told.
-- As a customer: the same wipe as a customer's own deletion (live bookings cancelled, personal data out).
-- The server route /api/admin/delete-account then disables the login and removes the shop's stored photos.

alter table shops add column if not exists deleted_at timestamptz;

-- ============================================================ a deleted shop stays deleted
/** A deleted shop can't be shown to customers again (admin_set_verified or anything else). */
create or replace function shops_deleted_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.deleted_at is not null and (new.is_verified or new.deleted_at is null) then
    raise exception 'المحل ده اتمسح مع حساب صاحبه، ومينفعش يرجع.' using errcode = 'P0001', hint = 'shop_deleted';
  end if;
  return new;
end $$;
drop trigger if exists shops_deleted_guard on shops;
create trigger shops_deleted_guard before update on shops for each row execute function shops_deleted_guard();

-- Owner and staff rights end with the shop (an old login token of the deleted owner can't change anything).
create or replace function is_shop_staff(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shops s where s.id = p_shop and s.owner_id = auth.uid() and s.deleted_at is null)
      or exists (select 1 from chairs c join shops s on s.id = c.shop_id
                 where c.shop_id = p_shop and c.profile_id = auth.uid() and s.deleted_at is null);
$$;

create or replace function is_shop_owner(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shops where id = p_shop and owner_id = auth.uid() and deleted_at is null) or is_admin()
$$;

-- ============================================================ internal steps
/** Internal: cancels a person's live bookings and home visits as a customer (the shops are told). */
create or replace function erase_customer_bookings(p_user uuid) returns int
language plpgsql security definer set search_path = public as $$
declare g record; h record; n int := 0; nm text;
begin
  for g in select coalesce(group_id, id) as gid, min(shop_id::text)::uuid as sid, min(name) as name, bool_or(status <> 'requested') as accepted
           from tickets where customer_id = p_user and status in ('requested', 'booked', 'queued', 'called', 'serving')
           group by coalesce(group_id, id) loop
    perform 1 from shops where id = g.sid for update;
    update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null
      where ticket_id in (select id from tickets where coalesce(group_id, id) = g.gid and customer_id = p_user);
    update tickets set status = 'cancelled', chair_id = null, responded_at = coalesce(responded_at, now())
      where coalesce(group_id, id) = g.gid and customer_id = p_user and status in ('requested', 'booked', 'queued', 'called', 'serving');
    if g.accepted then   -- a request the shop never answered needs no message
      perform notify_user((select owner_id from shops where id = g.sid), g.sid, 'warn', 'حجز اتلغى',
        format('حجز %s اتلغى عشان حسابه اتمسح.', coalesce(nullif(g.name, ''), 'زبون')));
    end if;
    perform refresh_shop_counts(g.sid);
    n := n + 1;
  end loop;
  for h in select r.id, o.shop_id from home_requests r left join home_offers o on o.id = r.chosen_offer
           where r.customer_id = p_user and r.status in ('open', 'booked') loop
    update home_requests set status = 'cancelled' where id = h.id;
    if h.shop_id is not null then
      perform notify_user((select owner_id from shops where id = h.shop_id), h.shop_id, 'warn', 'الحلاقة في البيت اتلغت', 'الزبون مسح حسابه، فالميعاد اتلغى.');
    end if;
  end loop;
  return n;
end $$;

/** Internal: closes one shop for good (see the top of this file). Returns how many bookings were cancelled. */
create or replace function close_deleted_shop(p_shop uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s shops; c record; h record; n_tk int := 0; n_inv int := 0; n_team int := 0;
begin
  select * into s from shops where id = p_shop for update;
  if s.id is null or s.deleted_at is not null then return jsonb_build_object('bookings', 0, 'invoices', 0, 'team', 0); end if;

  -- live bookings: cancelled, every customer told once
  for c in select distinct customer_id from tickets
           where shop_id = p_shop and customer_id is not null and status in ('requested', 'booked', 'queued', 'called', 'serving') loop
    perform notify_user(c.customer_id, p_shop, 'warn', 'حجزك اتلغى',
      format('%s مبقاش على احلقلي، فحجزك اتلغى. احجز في محل تاني قريب.', s.name));
  end loop;
  update tickets set status = 'cancelled', chair_id = null, responded_at = coalesce(responded_at, now())
    where shop_id = p_shop and status in ('requested', 'booked', 'queued', 'called', 'serving');
  get diagnostics n_tk = row_count;
  update chairs set status = 'off', ticket_id = null, ends_at = null, grace_until = null where shop_id = p_shop;

  -- home visits: offers withdrawn; a visit booked with this shop is cancelled and its customer told
  update home_offers set status = 'withdrawn' where shop_id = p_shop and status = 'sent';
  for h in select r.id, r.customer_id from home_requests r join home_offers o on o.id = r.chosen_offer
           where o.shop_id = p_shop and r.status = 'booked' loop
    update home_requests set status = 'cancelled' where id = h.id;
    perform notify_user(h.customer_id, p_shop, 'warn', 'الحلاقة في البيت اتلغت',
      format('%s مبقاش على احلقلي، فالميعاد اتلغى. اعمل طلب جديد.', s.name));
  end loop;

  -- احلقلي's plan: an unpaid invoice is voided (paid ones stay on record), nothing renews
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending';
  get diagnostics n_inv = row_count;
  update subscriptions set status = 'canceled', auto_renew = false, renew_approved_at = null,
    trial_ends_at = case when status = 'trial' then least(coalesce(trial_ends_at, now()), now()) else trial_ends_at end,
    updated_at = now()
    where shop_id = p_shop;

  -- the team: other barbers' accounts are unlinked and told (their accounts stay)
  for c in select id, profile_id from chairs where shop_id = p_shop and profile_id is not null and profile_id <> s.owner_id loop
    perform notify_user(c.profile_id, null, 'warn', 'المحل اتقفل', format('%s اتقفل على احلقلي، فحسابك اتفصل عنه.', s.name));
    n_team := n_team + 1;
  end loop;
  update attendance set out_at = now() where shop_id = p_shop and out_at is null;
  update chairs set profile_id = null, role = 'barber' where shop_id = p_shop;
  update barber_profiles set active = false, photo_url = null where chair_id in (select id from chairs where shop_id = p_shop);

  -- the map: a claimed listing goes back to «not on احلقلي»
  update listings set claimed_shop_id = null, updated_at = now() where claimed_shop_id = p_shop;

  update shops set is_verified = false, is_open = false, everywhere = false, badge = false, home_service = false,
    auto_accept = false, auto_advance = false, photos = '{}', google_place_id = null, offer = null,
    invite_code = gen_invite_code(), queue_len = 0, free_chairs = 0, deleted_at = now()
    where id = p_shop;
  return jsonb_build_object('bookings', n_tk, 'invoices', n_inv, 'team', n_team);
end $$;

-- ============================================================ the admin's actions
/**
 * Admin: deletes a barber's or a shop owner's account (any account except an admin's or their own).
 * Returns what was done, plus the ids of the closed shops (the server removes their stored photos).
 * Safe to repeat: an already deleted account returns {"already": true}.
 */
create or replace function admin_delete_account(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p profiles; s record; c record; r jsonb; shops_ uuid[] := '{}'; pics text[] := '{}';
        n_tk int := 0; n_inv int := 0; n_team int := 0; n_chairs int := 0; n_own int;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_user = auth.uid() then raise exception 'مينفعش تمسح حسابك من هنا.' using errcode = 'P0001', hint = 'own_account'; end if;
  select * into p from profiles where id = p_user for update;
  if p.id is null then raise exception 'الحساب ده مش موجود.' using errcode = 'P0001', hint = 'account_not_found'; end if;
  if p.deleted_at is not null then return jsonb_build_object('already', true, 'shops', '[]'::jsonb, 'photos', '[]'::jsonb); end if;
  if p.role = 'admin' then raise exception 'ده حساب إدارة. شيل صلاحية الإدارة الأول.' using errcode = 'P0001', hint = 'admin_account'; end if;

  -- 1. every shop they own is closed
  for s in select id from shops where owner_id = p_user and deleted_at is null order by created_at loop
    pics := pics || coalesce((select sh.photos from shops sh where sh.id = s.id), '{}');
    r := close_deleted_shop(s.id);
    n_tk := n_tk + (r->>'bookings')::int; n_inv := n_inv + (r->>'invoices')::int; n_team := n_team + (r->>'team')::int;
    shops_ := shops_ || s.id;
  end loop;

  -- 2. chairs in other people's shops: unlinked, the owner told
  for c in select ch.id, ch.shop_id, ch.barber_name, sh.owner_id, bp.photo_url from chairs ch join shops sh on sh.id = ch.shop_id
           left join barber_profiles bp on bp.chair_id = ch.id
           where ch.profile_id = p_user loop
    update attendance set out_at = now() where shop_id = c.shop_id and profile_id = p_user and out_at is null;
    update chairs set profile_id = null, role = 'barber' where id = c.id;
    update barber_profiles set photo_url = null, bio = '' where chair_id = c.id;
    if c.photo_url is not null then pics := pics || c.photo_url; end if;
    perform notify_user(c.owner_id, c.shop_id, 'warn', 'حساب حلاق اتمسح',
      format('حساب %s اتمسح، فاتفصل عن كرسيه. الكرسي فاضل باسمه، وتقدر تشيله أو تديه لحد تاني من «الفريق».', c.barber_name));
    n_chairs := n_chairs + 1;
  end loop;

  -- 3. as a customer, and the personal data (same as a customer's own deletion)
  n_own := erase_customer_bookings(p_user);
  update tickets set name = 'زبون', phone = null where customer_id = p_user;
  update home_requests set address = '', notes = '' where customer_id = p_user;
  update home_messages set body = '—' where sender = p_user;
  delete from favorites where customer_id = p_user;
  delete from push_subs where user_id = p_user;
  delete from push_tokens where user_id = p_user;
  delete from recovery_emails where user_id = p_user;
  delete from notifications where user_id = p_user;
  delete from booking_requests where customer_id = p_user;
  update profiles set full_name = 'زبون', phone = null, phone_verified = false, deleted_at = now() where id = p_user;

  return jsonb_build_object('already', false, 'shops', to_jsonb(shops_), 'photos', to_jsonb(pics),
    'bookings_cancelled', n_tk + n_own, 'invoices_voided', n_inv, 'team_unlinked', n_team, 'chairs_unlinked', n_chairs);
end $$;

/** Admin: barbers and shop owners (not deleted), by name or phone, with what deleting each one would touch. */
create or replace function admin_accounts(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := trim(coalesce(p_q, ''));
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if length(q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone, 'role', p.role, 'created_at', p.created_at,
      'owns', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'is_verified', s.is_verified,
                 'live_bookings', (select count(*) from tickets t where t.shop_id = s.id and t.status in ('requested', 'booked', 'queued', 'called', 'serving')),
                 'team', (select count(*) from chairs c where c.shop_id = s.id and c.profile_id is not null and c.profile_id <> p.id),
                 'pending_invoices', (select count(*) from invoices i where i.shop_id = s.id and i.status = 'pending'),
                 'paid_invoices', (select count(*) from invoices i where i.shop_id = s.id and i.status = 'paid'),
                 'receipts', (select count(*) from receipts r where r.shop_id = s.id)) order by s.created_at)
               from shops s where s.owner_id = p.id and s.deleted_at is null), '[]'::jsonb),
      'works_at', coalesce((select jsonb_agg(distinct s.name) from chairs c join shops s on s.id = c.shop_id
                            where c.profile_id = p.id and s.owner_id <> p.id and s.deleted_at is null), '[]'::jsonb)) as x
    from profiles p
    where p.deleted_at is null and p.role <> 'admin'
      and (p.role = 'barber' or exists (select 1 from shops where owner_id = p.id) or exists (select 1 from chairs where profile_id = p.id))
      and (p.full_name ilike '%' || q || '%'
           or (regexp_replace(q, '[^0-9+]', '', 'g') <> '' and coalesce(p.phone, '') like '%' || regexp_replace(q, '[^0-9+]', '', 'g') || '%'))
    order by p.full_name limit 30) y), '[]'::jsonb);
end $$;

-- ============================================================ admin lists leave deleted shops out (or mark them)
/** Shops waiting for activation: a deleted shop isn't waiting for anything. */
create or replace function admin_pending_shops() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng,
      'owner', p.full_name, 'phone', p.phone, 'chairs', (select count(*) from chairs c where c.shop_id = s.id),
      'created_at', s.created_at, 'google_place_id', s.google_place_id,
      'plan_name', (select pl.name from subscriptions su join plans pl on pl.key = su.plan where su.shop_id = s.id)) order by s.created_at)
    from shops s join profiles p on p.id = s.owner_id
    where not s.is_verified and s.deleted_at is null), '[]'::jsonb);
end $$;

/** Every shop, searchable; a deleted one is marked (deleted_at) and listed last. */
create or replace function admin_shops(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || trim(coalesce(p_q, '')) || '%';
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'deleted_at') is not null, (x->>'created_at') desc) from (
    select jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'area', s.area, 'is_verified', s.is_verified,
             'everywhere', s.everywhere, 'badge', s.badge, 'is_open', s.is_open, 'state', sub_state(s.id),
             'plan', pl.name, 'owner', p.full_name, 'phone', p.phone, 'created_at', s.created_at, 'deleted_at', s.deleted_at,
             'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
             'bookings_30d', (select count(*) from tickets t where t.shop_id = s.id and t.source = 'app' and t.created_at > now() - interval '30 days')) as x
    from shops s left join profiles p on p.id = s.owner_id
         left join subscriptions su on su.shop_id = s.id left join plans pl on pl.key = su.plan
    where s.name ilike q or s.area ilike q or coalesce(p.phone, '') ilike q or coalesce(p.full_name, '') ilike q
    order by s.deleted_at is not null, s.created_at desc limit 200) y), '[]'::jsonb);
end $$;

/** The numbers: deleted shops and deleted accounts are not counted as shops, pending shops or customers. */
create or replace function admin_stats(p_days int default 14) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d int := least(greatest(coalesce(p_days, 14), 1), 90); since timestamptz;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  since := now() - make_interval(days => d);
  return jsonb_build_object(
    'days', d,
    'shops', (select count(*) from shops where deleted_at is null),
    'shops_live', (select count(*) from shops s where s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace')),
    'shops_pending', (select count(*) from shops where not is_verified and deleted_at is null),
    'shops_trial', (select count(*) from subscriptions su join shops s on s.id = su.shop_id
                    where su.status = 'trial' and su.trial_ends_at > now() and s.deleted_at is null),
    'shops_paying', (select count(*) from subscriptions where status = 'active' and period_end > now()),
    'shops_new', (select count(*) from shops where created_at > since and deleted_at is null),
    'customers', (select count(*) from profiles where role = 'customer' and deleted_at is null),
    'customers_new', (select count(*) from profiles where role = 'customer' and created_at > since and deleted_at is null),
    'bookings', (select count(*) from tickets where source = 'app' and created_at > since),
    'accepted', (select count(*) from tickets where source = 'app' and created_at > since and status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show')),
    'rejected', (select count(*) from tickets where source = 'app' and created_at > since and status in ('rejected', 'expired')),
    'finished', (select count(*) from tickets where created_at > since and status in ('done', 'paid')),
    'no_shows', (select count(*) from tickets where created_at > since and status = 'no_show'),
    'home_requests', (select count(*) from home_requests where created_at > since),
    'revenue_month_egp', (select coalesce(sum(egp), 0) from invoices where status = 'paid' and settled_at >= date_trunc('month', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo'),
    'revenue_period_egp', (select coalesce(sum(egp), 0) from invoices where status = 'paid' and settled_at > since),
    'payments_waiting', (select count(*) from invoices where status = 'pending' and submitted_at is not null),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'bookings', b, 'finished', f) order by day) from (
        select (created_at at time zone 'Africa/Cairo')::date as day, count(*) filter (where source = 'app') as b,
               count(*) filter (where status in ('done', 'paid')) as f
        from tickets where created_at > since group by 1) x), '[]'::jsonb),
    'by_area', coalesce((select jsonb_agg(jsonb_build_object('area', area, 'n', n) order by n desc) from (
        select coalesce(nullif(split_part(area, '،', 1), ''), 'من غير منطقة') as area, count(*) as n from shops where is_verified group by 1 order by 2 desc limit 10) x), '[]'::jsonb)
  );
end $$;

-- ============================================================ grants
do $$
declare f text;
begin
  foreach f in array array['shops_deleted_guard()', 'erase_customer_bookings(uuid)', 'close_deleted_shop(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
