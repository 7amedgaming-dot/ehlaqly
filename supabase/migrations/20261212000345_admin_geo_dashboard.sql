-- Admin 2.0 §18 (owner, 2026-12-09): where احلقلي is, read only. «shops.read».
-- Registered shops (with their state and plan) and map listings (OSM / manual, never shown as taking bookings) are
-- returned apart. Demand is bookings per area and per ~5 km cell (counts only, no person). Also: areas with no
-- live shop, shops whose pin is outside Egypt, and possible duplicates (two live shops less than 60 m apart).
-- Filters: plan, state (live / hidden / off / suspended), area.

create or replace function admin_geo(p_plan text default null, p_state text default null, p_area text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a text := nullif(btrim(coalesce(p_area, '')), '');
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_state is not null and p_state not in ('live', 'hidden', 'off', 'suspended') then raise exception 'الحالة مش مظبوطة.' using errcode = 'P0001'; end if;
  return (with s as (
      select x.id, x.name, x.area, x.lat, x.lng, su.plan, sub_state(x.id) as sub,
             case when x.admin_suspended then 'suspended' when x.admin_hidden then 'hidden' when shop_listed(x.id) then 'live' else 'off' end as state,
             (select count(*) from tickets t where t.shop_id = x.id and t.created_at > now() - interval '30 days') as b30
      from shops x left join subscriptions su on su.shop_id = x.id
      where x.deleted_at is null and not is_test_profile(x.owner_id)
    ), f as (
      select * from s where (p_plan is null or plan = p_plan) and (p_state is null or state = p_state) and (a is null or area = a)
    )
    select jsonb_build_object(
      'shops', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'area', area, 'lat', round(lat::numeric, 5), 'lng', round(lng::numeric, 5),
                 'plan', plan, 'state', state, 'sub', sub, 'b30', b30)) from f), '[]'::jsonb),
      'totals', (select jsonb_build_object('shops', count(*), 'live', count(*) filter (where state = 'live'),
                 'paying', count(*) filter (where sub = 'active'), 'bookings_30d', coalesce(sum(b30), 0)) from f),
      'by_area', coalesce((select jsonb_agg(y.x order by y.shops desc) from (
                 select jsonb_build_object('area', coalesce(nullif(area, ''), '—'), 'shops', count(*), 'live', count(*) filter (where state = 'live'),
                   'paying', count(*) filter (where sub = 'active'), 'bookings_30d', sum(b30),
                   'listings', (select count(*) from listings l where l.address ilike '%' || nullif(f.area, '') || '%')) as x, count(*) as shops
                 from f group by area) y), '[]'::jsonb),
      -- ~5 km cells (0.05°): bookings of the last 30 days by the shop's place, counts only
      'demand', coalesce((select jsonb_agg(jsonb_build_object('lat', la, 'lng', ln, 'n', n)) from (
                 select round((lat / 0.05)::numeric) * 0.05 as la, round((lng / 0.05)::numeric) * 0.05 as ln, sum(b30) as n
                 from f where b30 > 0 group by 1, 2) d), '[]'::jsonb),
      'listings', (select count(*) from listings),
      'uncovered', coalesce((select jsonb_agg(p.name order by p.sort, p.name) from platform_areas p
                 where p.active and not exists (select 1 from s where s.area = p.name and s.state = 'live')), '[]'::jsonb),
      'bad_pins', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'lat', lat, 'lng', lng))
                 from s where not (lat between 22 and 32 and lng between 24.5 and 37)), '[]'::jsonb),
      'duplicates', coalesce((select jsonb_agg(jsonb_build_object('a', jsonb_build_object('id', p.id, 'name', p.name),
                   'b', jsonb_build_object('id', q.id, 'name', q.name), 'm', round(m)))
                 from (select p.id as pid, q.id as qid,
                         6371000 * 2 * asin(sqrt(power(sin(radians(q.lat - p.lat) / 2), 2)
                           + cos(radians(p.lat)) * cos(radians(q.lat)) * power(sin(radians(q.lng - p.lng) / 2), 2))) as m
                       from s p join s q on p.id < q.id and abs(p.lat - q.lat) < 0.001 and abs(p.lng - q.lng) < 0.001
                       where p.state <> 'suspended' and q.state <> 'suspended') d
                 join s p on p.id = d.pid join s q on q.id = d.qid where d.m < 60), '[]'::jsonb)));
end $$;

do $$ begin
  revoke all on function admin_geo(text, text, text) from public, anon;
  grant execute on function admin_geo(text, text, text) to authenticated;
end $$;
