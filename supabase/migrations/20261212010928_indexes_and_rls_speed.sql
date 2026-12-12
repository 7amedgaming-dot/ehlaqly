-- perf: indexes and RLS speed (refactor plan PR 3, audit 2026-12-11)
-- 1. tickets (customer_id, requested_at desc): my_bookings() and book()'s active check no longer scan tickets.
-- 2. RLS on tickets, invoices, subscriptions, shop_usage, shop_pay_settings: auth.uid() / is_admin() run once per
--    query as (select …), and the per-row is_shop_staff / is_shop_owner become «shop_id in (the user's shops)»,
--    worked out once. Same rows as before.
-- 3. nearby_shops and shops_search: «everywhere or bbox» split into two branches so the bbox one uses shops_geo.
-- 4. Indexes on hot foreign keys.

-- ============================================================ 1. tickets by customer
create index if not exists tickets_customer on tickets (customer_id, requested_at desc);

-- ============================================================ 2. RLS
/** Internal (RLS): the shops the caller works in, the same rows is_shop_staff() is true for. */
create or replace function my_staff_shop_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select s.id from shops s where s.owner_id = auth.uid() and s.deleted_at is null
  union
  select c.shop_id from chairs c join shops s on s.id = c.shop_id where c.profile_id = auth.uid() and s.deleted_at is null
$$;

/** Internal (RLS): the shops the caller owns, the same rows is_shop_owner() is true for, the admin aside. */
create or replace function my_owned_shop_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select s.id from shops s where s.owner_id = auth.uid() and s.deleted_at is null
$$;

-- policies run as the caller, so both browser roles need them; they show only the caller's own shops
grant execute on function my_staff_shop_ids(), my_owned_shop_ids() to public;

drop policy if exists tickets_read on tickets;
create policy tickets_read on tickets for select using (
  customer_id = (select auth.uid()) or shop_id in (select my_staff_shop_ids()) or (select is_admin()));

drop policy if exists invoices_read on invoices;
create policy invoices_read on invoices for select using (shop_id in (select my_owned_shop_ids()) or (select is_admin()));

drop policy if exists subs_read on subscriptions;
create policy subs_read on subscriptions for select using (shop_id in (select my_staff_shop_ids()) or (select is_admin()));

drop policy if exists usage_read on shop_usage;
create policy usage_read on shop_usage for select using (shop_id in (select my_staff_shop_ids()) or (select is_admin()));

drop policy if exists pay_read on shop_pay_settings;
create policy pay_read on shop_pay_settings for select using (
  shop_id in (select my_staff_shop_ids()) or (select is_admin())
  or exists (select 1 from tickets t where t.shop_id = shop_pay_settings.shop_id and t.customer_id = (select auth.uid())
             and t.status in ('booked', 'queued', 'called', 'serving', 'done')));

-- ============================================================ 3. nearby_shops / shops_search
-- live version from 20261212000358_location_system_v2.sql, the bbox filter split into its own branch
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
    -- two branches so the bbox one can use shops_geo (an «everywhere or bbox» filter scans every shop)
    select s.*, 6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
      + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))) as km, box.r
    from shops s, box
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
      and s.everywhere
    union all
    select s.*, 6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
      + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))) as km, box.r
    from shops s, box
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
      and not s.everywhere and s.lat between p_lat - box.dlat and p_lat + box.dlat
      and s.lng between p_lng - box.dlng and p_lng + box.dlng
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

-- live version from 20261212000358_location_system_v2.sql, the bbox filter split into its own branch
create or replace function shops_search(p_lat double precision default null, p_lng double precision default null,
                                        p_radius_km double precision default 5, p_q text default null,
                                        p_governorate text default null, p_city int default null, p_service text default null,
                                        p_limit int default 20, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare located boolean := p_lat is not null and p_lng is not null; r double precision; dlat double precision; dlng double precision;
        q text := nullif(trim(ar_norm(p_q)), ''); lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
        off int := least(greatest(coalesce(p_offset, 0), 0), 2000); total int; rows_ jsonb;
begin
  if located and (p_lat not between -90 and 90 or p_lng not between -180 and 180) then
    raise exception 'المكان مش مظبوط.' using errcode = 'P0001';
  end if;
  if located then
    select x into r from unnest(array[1, 3, 5, 10, 20]::float8[]) x order by abs(x - coalesce(p_radius_km, 5)), x limit 1;
    dlat := r / 111.0; dlng := r / (111.0 * greatest(cos(radians(p_lat)), 0.01));
  end if;
  with base as (
    -- two branches so the located one can use shops_geo (an «everywhere or bbox» filter scans every shop)
    select s.id, s.everywhere, s.rating_avg, s.rating_count, s.name, s.featured_until, s.featured_from, s.featured_order,
      case when located and not s.everywhere then 6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
        + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))) end as km,
      coalesce(s.city_id, nearest_city(s.lat, s.lng)) as city
    from shops s
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
      and (not located or s.everywhere)
      and (p_service is null or svc_offered(s.id, p_service))
    union all
    select s.id, s.everywhere, s.rating_avg, s.rating_count, s.name, s.featured_until, s.featured_from, s.featured_order,
      case when located and not s.everywhere then 6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
        + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))) end as km,
      coalesce(s.city_id, nearest_city(s.lat, s.lng)) as city
    from shops s
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
      and located and not s.everywhere and s.lat between p_lat - dlat and p_lat + dlat and s.lng between p_lng - dlng and p_lng + dlng
      and (p_service is null or svc_offered(s.id, p_service))
  ), hit as (
    select b.*, c.governorate as gov, c.name as city_name, g.name as gov_name
    from base b left join eg_cities c on c.id = b.city left join eg_governorates g on g.code = c.governorate
    where (not located or b.everywhere or b.km <= r)
      and (p_governorate is null or c.governorate = p_governorate)
      and (p_city is null or b.city = p_city)
      and (q is null or position(q in ar_norm(concat_ws(' ', b.name, (select area from shops where id = b.id), g.name, c.name,
            (select string_agg(coalesce(ss.display_name, sc.name), ' ') from service_catalog sc
               left join shop_services ss on ss.shop_id = b.id and ss.key = sc.key where svc_offered(b.id, sc.key))))) > 0)
  )
  select count(*)::int, coalesce(jsonb_agg(card order by rn) filter (where rn > off and rn <= off + lim), '[]')
  into total, rows_
  from (
    select h.id, row_number() over (order by h.everywhere desc, case when located then h.km end,
                                    (h.featured_until > now() and (h.featured_from is null or h.featured_from <= now())) desc nulls last,
                                    h.rating_avg desc nulls last, h.name, h.id) as rn,
      (select to_jsonb(n) - 'distance_km' from nearby_shops_card(h.id) n)
        || jsonb_build_object('distance_km', case when located and not h.everywhere then round(h.km::numeric, 2) end,
                              'governorate', h.gov, 'gov_name', h.gov_name, 'city', h.city, 'city_name', h.city_name,
                              'featured_order', case when h.featured_until > now() then h.featured_order end) as card
    from hit h
  ) x;
  return jsonb_build_object('located', located, 'radius', r, 'total', total, 'offset', off, 'shops', rows_);
end $$;

-- ============================================================ 4. foreign key indexes
create index if not exists chairs_ticket_id on chairs (ticket_id) where ticket_id is not null;
create index if not exists chairs_shop_custom_role on chairs (shop_id, custom_role_id) where custom_role_id is not null;
create index if not exists subscriptions_next_plan_invoice on subscriptions (next_plan_invoice) where next_plan_invoice is not null;
create index if not exists subscriptions_temp_invoice on subscriptions (temp_invoice) where temp_invoice is not null;
create index if not exists invoices_coupon on invoices (coupon) where coupon is not null;
create index if not exists shops_city_id on shops (city_id) where city_id is not null;
create index if not exists shops_governorate on shops (governorate) where governorate is not null;
create index if not exists listings_city_id on listings (city_id) where city_id is not null;
