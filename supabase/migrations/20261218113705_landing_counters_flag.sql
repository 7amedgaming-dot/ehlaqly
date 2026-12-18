-- Landing 3.0, LP3-05 follow-up (owner 2026-12-18): hide the shop and area counters until launch.
-- Most listed shops before launch are the team's and testers'. Admin «المفاتيح» → landing_counters turns them on;
-- the shop cards (each shop's own consent) are not affected.

insert into feature_flags (key, enabled, note)
values ('landing_counters', false, 'عدّاد المحلات والمناطق في الصفحة الرئيسية (شغّله بعد الإطلاق)')
on conflict (key) do nothing;

create or replace function public.landing_proof() returns jsonb
language sql stable security definer set search_path = public as $$
  with live as (
    select s.id, s.slug, s.name, s.area, s.photos, s.landing_show, s.rating_count, s.created_at,
           case when not s.everywhere and s.lat is not null and s.lng is not null
                then coalesce(s.city_id, nearest_city(s.lat, s.lng)) end as city
    from shops s
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
      and not is_test_profile(s.owner_id)
  ), n as (
    select count(*)::int as shops, count(distinct city)::int as areas from live
  )
  select jsonb_build_object(
    'shops', case when flag_on('landing_counters') and n.shops >= 20 then n.shops end,
    'areas', case when flag_on('landing_counters') and n.areas >= 3 then n.areas end,
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'area', c.area, 'photo', c.photos[1])
                       order by c.rating_count desc nulls last, c.created_at)
      from (select * from live
            where landing_show and cardinality(photos) > 0 and slug is not null
            order by rating_count desc nulls last, created_at limit 6) c), '[]'::jsonb))
  from n
$$;
