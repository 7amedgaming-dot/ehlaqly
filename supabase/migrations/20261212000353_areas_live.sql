-- Owner (2026-12-09): the customer app suggests only areas where احلقلي already has shops.
--   areas_live(): the areas of the shops a customer can find today, grouped by the shop's own area text
--   (spaces tidied), with the centre of those shops and how many there are. «Live» is exactly what
--   nearby_shops() shows: verified, not deleted, not hidden or suspended by the admin, on a plan customers can
--   see (shop_listed(), so the internal «سيستم» plan is out), and in trial, active or grace. Shops shown
--   «everywhere» (test shops) and shops with no area text or no map point make no area.
--   areas_public() is unchanged: the barber's shop form still suggests every active area, so a barber can
--   open where احلقلي has no shop yet.

create or replace function areas_live() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'lat', lat, 'lng', lng, 'shops', shops)
                            order by shops desc, name), '[]'::jsonb)
  from (
    select min(a.name) as name, avg(a.lat) as lat, avg(a.lng) as lng, count(*)::int as shops
    from (
      select regexp_replace(btrim(s.area), '\s+', ' ', 'g') as name, s.lat, s.lng
      from shops s
      where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
        and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace')
        and not s.everywhere and s.lat is not null and s.lng is not null
        and btrim(coalesce(s.area, '')) <> ''
    ) a
    group by lower(a.name)
  ) g
$$;

do $$ begin
  revoke all on function areas_live() from public;
  grant execute on function areas_live() to anon, authenticated;
end $$;
