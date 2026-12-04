-- R25.3: approval, public visibility and administrative suspension are independent controls.
alter table shops add column admin_hidden boolean not null default false;
alter table shops add column admin_suspended boolean not null default false;
alter policy shops_read on shops using (
  (is_verified and deleted_at is null and not admin_hidden and not admin_suspended)
  or owner_id = auth.uid() or is_shop_staff(id) or is_admin()
);

create table shop_moderation_actions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  actor uuid not null,
  action text not null check (action in ('suspend','restore','hide','show')),
  reason text,
  created_at timestamptz not null default now(),
  check (action in ('hide','show') or coalesce(length(reason),0) between 3 and 180)
);
alter table shop_moderation_actions enable row level security;
revoke all on shop_moderation_actions from public, anon, authenticated;
create trigger platform_audit after insert on shop_moderation_actions
for each row execute function platform_audit_row('always', 'id');

create function admin_shop_set_control(p_shop uuid, p_action text, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare current_shop shops; why text := nullif(btrim(p_reason),'');
begin
  if not platform_can('shops.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_action is null or p_action not in ('suspend','restore','hide','show') then
    raise exception 'اختار إجراء للمحل.' using errcode = 'P0001';
  end if;
  if (p_action in ('suspend','restore') and coalesce(length(why),0) < 3) or length(why) > 180 then
    raise exception 'اكتب سبب الإجراء من ٣ لـ١٨٠ حرف.' using errcode = 'P0001';
  end if;
  select * into current_shop from shops where id=p_shop and deleted_at is null for update;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;

  if p_action = 'hide' and not current_shop.admin_hidden then
    update shops set admin_hidden=true where id=p_shop;
  elsif p_action = 'show' and current_shop.admin_hidden then
    update shops set admin_hidden=false where id=p_shop;
  elsif p_action = 'suspend' and not current_shop.admin_suspended then
    update shops set admin_suspended=true where id=p_shop;
  elsif p_action = 'restore' and current_shop.admin_suspended then
    update shops set admin_suspended=false where id=p_shop;
  else
    return;
  end if;
  insert into shop_moderation_actions(shop_id,actor,action,reason) values (p_shop,auth.uid(),p_action,why);
end $$;
revoke all on function admin_shop_set_control(uuid,text,text) from public, anon;
grant execute on function admin_shop_set_control(uuid,text,text) to authenticated;

create or replace function shop_visible(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shops s where s.id=p_shop and s.is_verified and s.deleted_at is null
    and not s.admin_hidden and not s.admin_suspended and sub_state(s.id) in ('trial','active','grace'))
$$;

create or replace function shop_bookable(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select shop_visible(p_shop) and shop_listed(p_shop)
$$;

create or replace function nearby_shops(p_lat double precision, p_lng double precision, p_radius_km double precision default 5)
returns table (id uuid, slug text, name text, area text, lat double precision, lng double precision, distance_km double precision,
               rating_avg numeric, rating_count int, is_open boolean, queue_len int, free_chairs int, chairs int,
               photo text, offer text, hours text, min_price int, google_place_id text, everywhere boolean, badge boolean,
               services text[], service_names text[], featured boolean, opens_at timestamptz)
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
    s.google_place_id, s.everywhere, s.badge,
    coalesce((select array_agg(c.key order by c.sort) from service_catalog c where svc_offered(s.id, c.key)), '{}'),
    coalesce((select array_agg(coalesce(ss.display_name, c.name) order by c.sort)
              from service_catalog c left join shop_services ss on ss.shop_id = s.id and ss.key = c.key
              where svc_offered(s.id, c.key)), '{}'),
    coalesce(s.featured_until > now() and (s.featured_from is null or s.featured_from <= now()), false),
    case when s.is_open then null else shop_next_open(s.id) end
  from shops s, box
  where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
    and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace')
    and (s.everywhere or (s.lat between p_lat - box.dlat and p_lat + box.dlat
                          and s.lng between p_lng - box.dlng and p_lng + box.dlng))
  order by s.everywhere desc, distance_km
  limit 100;
$$;

create or replace function shop_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'hours', s.hours, 'offer', s.offer,
    'photos', to_jsonb(s.photos), 'rating_avg', s.rating_avg, 'rating_count', s.rating_count, 'is_open', s.is_open,
    'grace_minutes', s.grace_minutes, 'loyalty10', s.loyalty10, 'google_place_id', s.google_place_id, 'badge', s.badge,
    'featured', coalesce(s.featured_until > now() and (s.featured_from is null or s.featured_from <= now()), false),
    'opens_at', case when s.is_open then null else shop_next_open(s.id) end,
    'bookable', shop_bookable(s.id), 'mode', shop_mode(s.id), 'home_service', s.home_service, 'chairs_count', (select count(*) from chairs where shop_id = s.id),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', coalesce(ss.display_name, c.name), 'duration_min', svc_minutes(s.id, c.key),
                                                              'price', svc_price(s, c.key), 'category', sg.category) order by c.sort)
                          from service_catalog c left join shop_services ss on ss.shop_id = s.id and ss.key = c.key
                          left join shop_service_categories sg on sg.shop_id = s.id and sg.key = c.key
                          where svc_offered(s.id, c.key)), '[]'::jsonb),
    'chairs', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'barber', ch.barber_name, 'status', ch.status, 'label', ch.label, 'off_reason', ch.off_reason) order by ch.position)
                        from chairs ch where ch.shop_id = s.id), '[]'::jsonb),
    -- true when customers can't see this shop yet: the page is the owner's preview
    'preview', not shop_bookable(s.id),
    'queue_len', s.queue_len, 'free_chairs', s.free_chairs,
    'pay', (select jsonb_build_object('vodafone', p.vodafone is not null, 'instapay', p.instapay is not null, 'card', p.card_pos or p.gateway_ready)
            from shop_pay_settings p where p.shop_id = s.id))
  from shops s
  where s.slug = p_slug and s.deleted_at is null
    and (shop_bookable(s.id) or is_shop_staff(s.id))
$$;

create or replace function shop_slots(p_shop uuid, p_day date, p_minutes int default 30) returns jsonb
language sql stable security definer set search_path = public as $$
  with w as (select book_lead_min, book_ahead_days from shops where id = p_shop and (shop_bookable(p_shop) or is_shop_staff(p_shop))),
  cap as (select greatest(count(*), 1)::int as n from chairs where shop_id = p_shop),
  need as (select appt_minutes(p_minutes) as m),
  day as (select (p_day::timestamp at time zone 'Africa/Cairo') as a, ((p_day + 1)::timestamp at time zone 'Africa/Cairo') as z),
  starts as (
    select (p_day + make_interval(mins => m)) at time zone 'Africa/Cairo' as at from generate_series(0, 23 * 60 + 30, 30) m
    union
    -- right after each booking that day ends (rounded up to 5 minutes)
    select appt_start(t.scheduled_at + make_interval(mins => appt_minutes(t.duration_min)) + interval '4 minutes 59 seconds')
    from tickets t, day
    where t.shop_id = p_shop and t.scheduled_at is not null and t.status in ('requested', 'booked', 'queued', 'called', 'serving')
      and t.scheduled_at >= day.a - interval '12 hours' and t.scheduled_at < day.z
  )
  select coalesce(jsonb_agg(jsonb_build_object('at', s.at,
           'free', greatest(cap.n - appt_load(p_shop, s.at, s.at + make_interval(mins => need.m)), 0)) order by s.at), '[]'::jsonb)
  from starts s, cap, need, day, w
  where s.at >= day.a and s.at < day.z
    and s.at >= now() + make_interval(mins => w.book_lead_min) and s.at <= now() + make_interval(days => w.book_ahead_days)
    and shop_open_at(p_shop, s.at)
    and not appt_in_break(p_shop, s.at, s.at + make_interval(mins => need.m - 5))
$$;

create or replace function shop_queue_state(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; wait int;
begin
  select * into s from shops where id = p_shop and deleted_at is null and (shop_bookable(p_shop) or is_shop_staff(p_shop));
  if s.id is null then return null; end if;
  select coalesce(ceil(max(start_min)), 0)::int into wait from shop_estimate(p_shop, now());
  return jsonb_build_object(
    'wait_min', wait,
    'limit', s.max_wait_min,
    'now_open', s.is_open and (s.max_wait_min is null or wait <= s.max_wait_min),
    'reason', case when not s.is_open then 'closed'
                   when s.max_wait_min is not null and wait > s.max_wait_min then 'busy' end);
end $$;

create or replace function admin_shops(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || trim(coalesce(p_q, '')) || '%';
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'deleted_at') is not null, (x->>'created_at') desc) from (
    select jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'area', s.area, 'is_verified', s.is_verified,
             'everywhere', s.everywhere, 'badge', s.badge,
             'admin_hidden', s.admin_hidden, 'admin_suspended', s.admin_suspended, 'is_open', s.is_open, 'state', sub_state(s.id),
             'featured_until', case when s.featured_until > now() then s.featured_until end,
             'featured_start_day', (s.featured_from at time zone 'Africa/Cairo')::date,
             'featured_end_day', case when s.featured_until > now() then ((s.featured_until - interval '1 microsecond') at time zone 'Africa/Cairo')::date end,
             'featured_order', s.featured_order,
             'plan', pl.name, 'owner', p.full_name, 'phone', p.phone, 'created_at', s.created_at, 'deleted_at', s.deleted_at,
             'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
             'bookings_30d', (select count(*) from tickets t where t.shop_id = s.id and t.source = 'app' and t.created_at > now() - interval '30 days'),
             'used', coalesce(u.tickets, 0), 'limit', pl.monthly_tickets,
             'usage_pct', case when pl.monthly_tickets is null then null else round(coalesce(u.tickets, 0) * 100.0 / pl.monthly_tickets)::int end) as x
    from shops s left join profiles p on p.id = s.owner_id
         left join subscriptions su on su.shop_id = s.id left join plans pl on pl.key = su.plan
         left join shop_usage u on u.shop_id = s.id and u.month = month_key(now())
    where s.name ilike q or s.area ilike q or coalesce(p.phone, '') ilike q or coalesce(p.full_name, '') ilike q
    order by s.deleted_at is not null, s.created_at desc limit 200) y), '[]'::jsonb);
end $$;

create function admin_shop_edit_identity(p_shop uuid, p_name text, p_area text) returns void
language plpgsql security definer set search_path = public as $$
declare shop_name text := btrim(coalesce(p_name,'')); shop_area text := btrim(coalesce(p_area,''));
begin
  if not platform_can('shops.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if length(shop_name) not between 2 and 80 or length(shop_area) > 160 then
    raise exception 'راجع اسم المحل والمنطقة.' using errcode = 'P0001';
  end if;
  update shops set name=shop_name, area=shop_area where id=p_shop and deleted_at is null;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
end $$;
revoke all on function admin_shop_edit_identity(uuid,text,text) from public, anon;
grant execute on function admin_shop_edit_identity(uuid,text,text) to authenticated;

create or replace function shop_home_status(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; su subscriptions; st text; ends timestamptz; why text[] := '{}'; owner_ boolean; pr shop_home_prefs;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  owner_ := is_shop_owner(p_shop) or is_admin();
  st := sub_state(p_shop);
  if s.deleted_at is not null then why := why || 'deleted'::text; end if;
  if s.admin_hidden or s.admin_suspended then why := why || 'held'::text;
  elsif not s.is_verified then why := why || coalesce(shop_approval_issue(s), 'review'); end if;
  if st not in ('trial', 'active', 'grace') then why := why || 'subscription'::text; end if;
  if not shop_listed(p_shop) then why := why || 'plan'::text; end if;
  su := effective_subscription(p_shop, now());
  select * into pr from shop_home_prefs where shop_id = p_shop and profile_id = auth.uid();
  ends := case st when 'trial' then su.trial_ends_at when 'active' then su.period_end
                  when 'grace' then case when su.status = 'active' and now() < su.period_end + interval '7 days'
                                         then su.period_end + interval '7 days' else su.temp_until end end;
  return jsonb_build_object(
    'visible', cardinality(why) = 0,
    'hidden_reasons', to_jsonb(why),
    'sub', case when owner_ then jsonb_build_object('state', st, 'ends_at', ends, 'auto_renew', coalesce(su.auto_renew, false),
             'days_left', case when ends is not null then greatest(0, ceil(extract(epoch from ends - now()) / 86400))::int end) end,
    'hide', to_jsonb(coalesce(pr.hide, '{}'::text[])),
    'order', to_jsonb(coalesce(pr.card_order, '{}'::text[])));
end $$;

create or replace function admin_shop_support_view(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare active_session shop_support_sessions; s shops;
begin
  if not platform_can('support.tickets') or not platform_can('shops.read') then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  select * into active_session from shop_support_sessions
  where shop_id = p_shop and actor = auth.uid() and ended_at is null and expires_at > now();
  if active_session.id is null then return null; end if;
  select * into s from shops where id = p_shop and deleted_at is null;
  if s.id is null then return null; end if;
  return jsonb_build_object(
    'id', active_session.id, 'expires_at', active_session.expires_at, 'reason', active_session.reason,
    'open', s.is_open, 'visible', shop_bookable(s.id), 'state', sub_state(p_shop),
    'chairs', (select count(*) from chairs where shop_id = p_shop),
    'requests', (select count(*) from tickets where shop_id = p_shop and status = 'requested'),
    'queued', (select count(*) from tickets where shop_id = p_shop and status in ('queued','called','serving')),
    'appointments', (select count(*) from tickets where shop_id = p_shop and status = 'booked'
        and scheduled_at >= (date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo')
        and scheduled_at < ((date_trunc('day', now() at time zone 'Africa/Cairo') + interval '1 day') at time zone 'Africa/Cairo'))
  );
end $$;
