-- customer search (phase 14: R22.4, R22.5)
--   * shop_next_open(shop): when a closed shop opens next, from its week hours (Cairo time).
--   * shops.featured_until: the admin features a shop until a date (admin_set_featured). Customers see a clear mark.
--   * nearby_shops returns the offered services (for the service filter and search), featured, and opens_at.
--   * shop_public returns featured and opens_at; admin_shops returns featured_until.

alter table shops add column if not exists featured_until timestamptz;

/** The next time the shop opens after p_at, from its week hours (no hours set = 9:00 every day). Null = closed all week. */
create or replace function shop_next_open(p_shop uuid, p_at timestamptz default now()) returns timestamptz
language plpgsql stable security definer set search_path = public as $$
declare local_day date := (p_at at time zone 'Africa/Cairo')::date; d date; h shop_hours; cand timestamptz;
        has_hours boolean := exists (select 1 from shop_hours where shop_id = p_shop);
begin
  for i in 0..7 loop
    d := local_day + i;
    if has_hours then
      select * into h from shop_hours where shop_id = p_shop and dow = extract(dow from d)::smallint;
      if not found or h.closed then continue; end if;
      cand := (d + h.opens) at time zone 'Africa/Cairo';
    else
      cand := (d + time '09:00') at time zone 'Africa/Cairo';
    end if;
    if cand > p_at then return cand; end if;
  end loop;
  return null;
end $$;

/** Admin: feature a shop for p_days days (0 or null = stop featuring). */
create or replace function admin_set_featured(p_shop uuid, p_days int) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare until timestamptz;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_days is not null and (p_days < 0 or p_days > 366) then
    raise exception 'المدة لازم تكون من 0 لـ 366 يوم.' using errcode = 'P0001';
  end if;
  until := case when coalesce(p_days, 0) = 0 then null else now() + make_interval(days => p_days) end;
  update shops set featured_until = until where id = p_shop and deleted_at is null;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  return until;
end $$;

-- live version: 20261212000127_plans_v2_system_tier; adds services, service_names, featured, opens_at.
-- The return type changes, so the function is dropped first.
drop function if exists nearby_shops(double precision, double precision, double precision);
create function nearby_shops(p_lat double precision, p_lng double precision, p_radius_km double precision default 5)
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
    coalesce(s.featured_until > now(), false),
    case when s.is_open then null else shop_next_open(s.id) end
  from shops s, box
  where s.is_verified and shop_listed(s.id)
    and sub_state(s.id) in ('trial', 'active', 'grace')
    and (s.everywhere or (s.lat between p_lat - box.dlat and p_lat + box.dlat
                          and s.lng between p_lng - box.dlng and p_lng + box.dlng))
  order by s.everywhere desc, distance_km
  limit 100;
$$;

-- live version: 20261212000127_plans_v2_system_tier; adds featured and opens_at
create or replace function shop_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'hours', s.hours, 'offer', s.offer,
    'photos', to_jsonb(s.photos), 'rating_avg', s.rating_avg, 'rating_count', s.rating_count, 'is_open', s.is_open,
    'grace_minutes', s.grace_minutes, 'loyalty10', s.loyalty10, 'google_place_id', s.google_place_id, 'badge', s.badge,
    'featured', coalesce(s.featured_until > now(), false),
    'opens_at', case when s.is_open then null else shop_next_open(s.id) end,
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

-- live version: 20261211100000_tier_desks; adds featured_until
create or replace function admin_shops(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || trim(coalesce(p_q, '')) || '%';
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'deleted_at') is not null, (x->>'created_at') desc) from (
    select jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'area', s.area, 'is_verified', s.is_verified,
             'everywhere', s.everywhere, 'badge', s.badge, 'is_open', s.is_open, 'state', sub_state(s.id),
             'featured_until', case when s.featured_until > now() then s.featured_until end,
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

do $$
begin
  -- nearby_shops is public (the nearby route calls it with the anon key); shop_next_open only reads public hours.
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant execute on function nearby_shops(double precision, double precision, double precision) to anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function nearby_shops(double precision, double precision, double precision) to authenticated;
  end if;
  -- admin RPC: signed-in only (the function checks is_admin)
  revoke all on function admin_set_featured(uuid, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function admin_set_featured(uuid, int) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function admin_set_featured(uuid, int) to authenticated; end if;
  -- internal helper: used inside the listing functions only
  revoke all on function shop_next_open(uuid, timestamptz) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function shop_next_open(uuid, timestamptz) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function shop_next_open(uuid, timestamptz) from authenticated; end if;
end $$;
