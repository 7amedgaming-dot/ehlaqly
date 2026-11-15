-- A shop the team marks «في كل مصر» shows up in every customer's nearby list, whatever the distance.
-- Used for the team's own test barber, so bookings can be tried from anywhere. Shown with a test badge.
alter table shops add column if not exists everywhere boolean not null default false;

drop function if exists nearby_shops(double precision, double precision, double precision);
create or replace function nearby_shops(p_lat double precision, p_lng double precision, p_radius_km double precision default 5)
returns table (id uuid, slug text, name text, area text, lat double precision, lng double precision, distance_km double precision,
               rating_avg numeric, rating_count int, is_open boolean, queue_len int, free_chairs int, chairs int,
               photo text, offer text, hours text, min_price int, google_place_id text, everywhere boolean)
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
    s.google_place_id, s.everywhere
  from shops s, box
  where s.is_verified
    and sub_state(s.id) in ('trial', 'active', 'grace')
    and (s.everywhere or (s.lat between p_lat - box.dlat and p_lat + box.dlat
                          and s.lng between p_lng - box.dlng and p_lng + box.dlng))
  order by s.everywhere desc, distance_km
  limit 100;
$$;

/** Admin: show a shop everywhere in Egypt (test shops), or back to distance only. */
create or replace function admin_set_everywhere(p_shop uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  update shops set everywhere = coalesce(p_on, false) where id = p_shop;
end $$;
