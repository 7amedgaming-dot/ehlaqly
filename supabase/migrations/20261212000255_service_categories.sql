-- Phase 08, R13.5 part 1: service categories («قص»، «دقن»، «عناية»…), chosen by the owner.
--   * shop_service_categories (shop, service key, category ≤ 30): its own table, because a row in shop_services
--     turns the shop's own price list on (svc_offered). No browser access; read through the functions below.
--   * shop_service_category_set(shop, key, category | '' = none): owner only.
--   * shop_service_list and shop_public return 'category' per service; the desk and the shop page group by it.
--   * shop_service_list (live 20261212000113) and shop_public (live 20261212000248) are copied with only the category added.
-- Options, bundles and price per worker (the rest of R13.5) come in their own PRs.

create table if not exists shop_service_categories (
  shop_id uuid not null references shops (id) on delete cascade,
  key text not null references service_catalog (key) on delete cascade,
  category text not null check (length(category) between 1 and 30),
  primary key (shop_id, key)
);
alter table shop_service_categories enable row level security;

/** Owner: put a service in a category ('' or null takes it out). */
create or replace function shop_service_category_set(p_shop uuid, p_key text, p_category text) returns text
language plpgsql security definer set search_path = public as $$
declare cat text := nullif(regexp_replace(trim(coalesce(p_category, '')), '\s+', ' ', 'g'), '');
begin
  perform require_owner(p_shop);
  if not exists (select 1 from service_catalog where key = p_key and (shop_id is null or shop_id = p_shop)) then
    raise exception 'الخدمة دي مش موجودة.' using errcode = 'P0001';
  end if;
  if cat is null then
    delete from shop_service_categories where shop_id = p_shop and key = p_key;
    return null;
  end if;
  if length(cat) > 30 then raise exception 'اسم التصنيف 30 حرف بالكتير.' using errcode = 'P0001'; end if;
  insert into shop_service_categories (shop_id, key, category) values (p_shop, p_key, cat)
  on conflict (shop_id, key) do update set category = excluded.category;
  return cat;
end $$;

create or replace function shop_service_list(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; own_list boolean;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  own_list := s.explicit_services or exists (select 1 from shop_services ss join service_catalog g on g.key = ss.key and g.shop_id is null where ss.shop_id = p_shop);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'key', c.key, 'name', coalesce(ss.display_name, c.name), 'duration_min', svc_minutes(p_shop, c.key), 'price', svc_price(s, c.key),
      'custom', c.shop_id is not null, 'chair_id', c.chair_id,
      'listed', ss.key is not null or (c.shop_id is null and not own_list),
      'active', coalesce(ss.active, c.shop_id is null and not own_list),
      'offered', svc_offered(p_shop, c.key),
      'description', coalesce(ss.description, ''), 'photo_url', ss.photo_url, 'category', sg.category) order by c.sort)
    from service_catalog c left join shop_services ss on ss.shop_id = p_shop and ss.key = c.key
    left join shop_service_categories sg on sg.shop_id = p_shop and sg.key = c.key
    where c.shop_id is null or c.shop_id = p_shop), '[]'::jsonb);
end $$;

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
                                                              'price', svc_price(s, c.key), 'category', sg.category) order by c.sort)
                          from service_catalog c left join shop_services ss on ss.shop_id = s.id and ss.key = c.key
                          left join shop_service_categories sg on sg.shop_id = s.id and sg.key = c.key
                          where svc_offered(s.id, c.key)), '[]'::jsonb),
    'chairs', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'barber', ch.barber_name, 'status', ch.status, 'label', ch.label, 'off_reason', ch.off_reason) order by ch.position)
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

do $$ begin
  revoke all on function chairs_off_reason_clear() from public;
  revoke all on function shop_chair_state(uuid, text), shop_chair_label(uuid, text), shop_chair_move(uuid, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function chairs_off_reason_clear() from anon, authenticated;
    revoke all on function shop_chair_state(uuid, text), shop_chair_label(uuid, text), shop_chair_move(uuid, int) from anon;
    grant execute on function shop_chair_state(uuid, text), shop_chair_label(uuid, text), shop_chair_move(uuid, int) to authenticated;
    execute 'grant select (label, off_reason) on public.chairs to anon, authenticated';
  end if;
end $$;

do $$ begin
  revoke all on table shop_service_categories from public;
  revoke all on function shop_service_category_set(uuid, text, text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table shop_service_categories from anon, authenticated;
    revoke all on function shop_service_category_set(uuid, text, text) from anon;
    grant execute on function shop_service_category_set(uuid, text, text) to authenticated;
  end if;
end $$;
