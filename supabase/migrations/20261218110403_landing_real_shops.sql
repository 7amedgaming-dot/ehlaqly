-- Landing 3.0, LP3-05 (owner 2026-12-18): real proof on the landing page, nothing invented.
--  * shops.landing_show: the owner's explicit consent to show the shop (name, area, cover photo) on the landing
--    page. Off by default; only the owner changes it (shop_landing_show). Not granted to browser roles.
--  * landing_proof(): public, aggregate counts of listed shops and areas, each hidden under the owner's floor
--    (20 shops, 3 areas), plus up to 6 cards of listed shops that consented and have a photo. Same listing rules
--    as shops_search / areas_live; deleted, hidden, suspended, System-plan, unsubscribed and test shops never count.

alter table public.shops add column if not exists landing_show boolean not null default false;

/** The owner reads (p_on null) or sets the landing consent; returns the value now stored. */
create or replace function public.shop_landing_show(p_shop uuid, p_on boolean default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare v boolean;
begin
  perform require_owner(p_shop);
  if p_on is not null then
    update shops set landing_show = p_on where id = p_shop and deleted_at is null;
  end if;
  select landing_show into v from shops where id = p_shop and deleted_at is null;
  return coalesce(v, false);
end $$;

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
    'shops', case when n.shops >= 20 then n.shops end,
    'areas', case when n.areas >= 3 then n.areas end,
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'area', c.area, 'photo', c.photos[1])
                       order by c.rating_count desc nulls last, c.created_at)
      from (select * from live
            where landing_show and cardinality(photos) > 0 and slug is not null
            order by rating_count desc nulls last, created_at limit 6) c), '[]'::jsonb))
  from n
$$;

revoke all on function public.shop_landing_show(uuid, boolean) from public, anon;
grant execute on function public.shop_landing_show(uuid, boolean) to authenticated;
revoke all on function public.landing_proof() from public;
grant execute on function public.landing_proof() to anon, authenticated;
