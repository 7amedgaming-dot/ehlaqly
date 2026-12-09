-- #310 (#304 parts 2 and 3, owner's decision 2026-12-09).
-- Part 2: shops saved before #308 (location_status 'legacy', branches included: a new branch starts 'legacy'
--   because it copies the main shop's pin) get one notice to update their place; the admin sees every shop's
--   location state and can ask an owner to update it. No shop is moved or hidden by us.
-- Part 3: the customer's area list is by city (the city the barber chose, or for a legacy shop the city nearest its
--   pin), with the governorate so the customer picks the governorate first; the nearby search is a real circle.

alter table shops add column if not exists location_asked_at timestamptz;   -- the last time the owner was asked to update

/** Internal: the city nearest a point (for shops saved before the city list). */
create or replace function nearest_city(p_lat double precision, p_lng double precision) returns int
language sql stable security definer set search_path = public as $$
  select c.id from eg_cities c
  where p_lat is not null and p_lng is not null
  order by power(c.lat - p_lat, 2) + power((c.lng - p_lng) * cos(radians(p_lat)), 2)
  limit 1
$$;

-- one notice to every owner whose shop still has a legacy place (kind 'warn': always delivered)
do $$
declare s record;
begin
  for s in select id, owner_id from shops where location_status = 'legacy' and deleted_at is null and owner_id is not null loop
    perform notify_user(s.owner_id, s.id, 'warn', 'حدّث موقع محلك',
      'برجاء تحديث موقع محلك على الخريطة عشان زباينك يقدروا يوصلولك بسهولة. افتح لوحة المحل ← «تحديث موقع المحل».');
    update shops set location_asked_at = now() where id = s.id;
  end loop;
end $$;

/** Admin: every shop's location state, the ones that need a look first. */
create or replace function admin_shop_locations() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'status', s.location_status,
      'source', s.location_source, 'accuracy', s.location_accuracy_m, 'updated_at', s.location_updated_at,
      'asked_at', s.location_asked_at, 'governorate', g.name, 'city', c.name, 'branch', s.main_shop_id is not null)
    order by case s.location_status when 'review' then 0 when 'legacy' then 1 else 2 end, s.name)
    from shops s left join eg_governorates g on g.code = s.governorate left join eg_cities c on c.id = s.city_id
    where s.deleted_at is null), '[]'::jsonb);
end $$;

/** Admin: ask the owner to update the shop's place (a notice; at most once a day). */
create or replace function admin_ask_location_update(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into s from shops where id = p_shop and deleted_at is null;
  if s.id is null then raise exception 'المحل مش موجود.' using errcode = 'P0001', hint = 'shop_not_found'; end if;
  if s.location_asked_at > now() - interval '1 day' then
    raise exception 'اتبعتله طلب النهارده. استنى لبكرة.' using errcode = 'P0001';
  end if;
  perform notify_user(s.owner_id, s.id, 'warn', 'حدّث موقع محلك',
    'برجاء تحديث موقع محلك على الخريطة عشان زباينك يقدروا يوصلولك بسهولة. افتح لوحة المحل ← «تحديث موقع المحل».');
  update shops set location_asked_at = now() where id = p_shop;
end $$;

-- live version: 20261212000353_areas_live.sql. Now by city (with its governorate), never the free address text.
create or replace function areas_live() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'city', c.id, 'governorate', g.code, 'gov_name', g.name,
                                               'lat', x.lat, 'lng', x.lng, 'shops', x.shops)
                            order by g.sort, x.shops desc, c.sort), '[]'::jsonb)
  from (
    select a.city, avg(a.lat) as lat, avg(a.lng) as lng, count(*)::int as shops
    from (
      select coalesce(s.city_id, nearest_city(s.lat, s.lng)) as city, s.lat, s.lng
      from shops s
      where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
        and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace')
        and not s.everywhere and s.lat is not null and s.lng is not null
    ) a
    where a.city is not null
    group by a.city
  ) x
  join eg_cities c on c.id = x.city
  join eg_governorates g on g.code = c.governorate
$$;

-- live version: 20261212000267_shop_moderation_controls.sql. The box stays (it uses the lat/lng range quickly);
-- a shop must also be inside the circle, so a 5 km search never shows a shop 7 km away in a corner of the box.
create or replace function nearby_shops(p_lat double precision, p_lng double precision, p_radius_km double precision default 5)
returns table (id uuid, slug text, name text, area text, lat double precision, lng double precision, distance_km double precision,
               rating_avg numeric, rating_count int, is_open boolean, queue_len int, free_chairs int, chairs int,
               photo text, offer text, hours text, min_price int, google_place_id text, everywhere boolean, badge boolean,
               services text[], service_names text[], featured boolean, opens_at timestamptz)
language sql stable security definer set search_path = public as $$
  with box as (
    select least(greatest(p_radius_km, 0.5), 30) as r,
           least(greatest(p_radius_km, 0.5), 30) / 111.0 as dlat,
           least(greatest(p_radius_km, 0.5), 30) / (111.0 * greatest(cos(radians(p_lat)), 0.01)) as dlng
  ), near as (
    select s.*, 6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
      + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))) as km, box.r
    from shops s, box
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace')
      and (s.everywhere or (s.lat between p_lat - box.dlat and p_lat + box.dlat
                            and s.lng between p_lng - box.dlng and p_lng + box.dlng))
  )
  select s.id, s.slug, s.name, s.area, s.lat, s.lng, round(s.km::numeric, 2)::double precision as distance_km,
    s.rating_avg, s.rating_count, s.is_open, s.queue_len, s.free_chairs,
    (select count(*)::int from chairs c where c.shop_id = s.id and c.status <> 'off'),
    s.photos[1], s.offer, s.hours,
    (select min(svc_price(sh, ss.key)) from shop_services ss, shops sh where sh.id = s.id and ss.shop_id = s.id),
    s.google_place_id, s.everywhere, s.badge,
    coalesce((select array_agg(c.key order by c.sort) from service_catalog c where svc_offered(s.id, c.key)), '{}'),
    coalesce((select array_agg(coalesce(ss.display_name, c.name) order by c.sort)
              from service_catalog c left join shop_services ss on ss.shop_id = s.id and ss.key = c.key
              where svc_offered(s.id, c.key)), '{}'),
    coalesce(s.featured_until > now() and (s.featured_from is null or s.featured_from <= now()), false),
    case when s.is_open then null else shop_next_open(s.id) end
  from near s
  where s.everywhere or s.km <= s.r
  order by s.everywhere desc, distance_km
  limit 100;
$$;

do $$ begin
  revoke all on function nearest_city(double precision, double precision) from public;
  revoke all on function admin_shop_locations(), admin_ask_location_update(uuid) from public;
  revoke all on function areas_live() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function nearest_city(double precision, double precision) from anon, authenticated;
    revoke all on function admin_shop_locations(), admin_ask_location_update(uuid) from anon;
    grant execute on function admin_shop_locations(), admin_ask_location_update(uuid) to authenticated;
    grant execute on function areas_live() to anon, authenticated;
  end if;
end $$;
