-- Signed-in preview only. Unverified shops can be previewed by their actual owner.
create or replace function shop_public_preview(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'hours', s.hours, 'offer', s.offer,
    'photos', to_jsonb(s.photos), 'rating_avg', s.rating_avg, 'rating_count', s.rating_count, 'is_open', s.is_open,
    'grace_minutes', s.grace_minutes, 'loyalty10', s.loyalty10, 'google_place_id', s.google_place_id, 'badge', s.badge,
    'bookable', false, 'mode', shop_mode(s.id), 'home_service', s.home_service, 'chairs_count', (select count(*) from chairs where shop_id = s.id),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'duration_min', c.duration_min,
                                                              'price', svc_price(s, c.key)) order by c.sort)
                          from service_catalog c where svc_offered(s.id, c.key)), '[]'::jsonb),
    'chairs', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'barber', ch.barber_name, 'status', ch.status) order by ch.position)
                        from chairs ch where ch.shop_id = s.id), '[]'::jsonb),
    'queue_len', s.queue_len, 'free_chairs', s.free_chairs,
    'pay', (select jsonb_build_object('vodafone', p.vodafone is not null, 'instapay', p.instapay is not null, 'card', p.card_pos or p.gateway_ready)
            from shop_pay_settings p where p.shop_id = s.id))
  from shops s
  where s.slug = p_slug and s.deleted_at is null and (
    s.owner_id = auth.uid() or (s.is_verified and is_shop_staff(s.id))
  )
$$;

create or replace function barber_public_preview(p_chair uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select barber_json(c, bp) || jsonb_build_object('shop', jsonb_build_object(
           'id', s.id, 'slug', s.slug, 'name', s.name, 'area', s.area, 'rating_avg', s.rating_avg,
           'rating_count', s.rating_count, 'is_open', s.is_open, 'badge', s.badge, 'bookable', false))
  from chairs c join shops s on s.id = c.shop_id left join barber_profiles bp on bp.chair_id = c.id
  where c.id = p_chair and s.deleted_at is null and (
    s.owner_id = auth.uid() or (s.is_verified and is_shop_staff(s.id))
  )
$$;

create function shop_barbers_preview(p_shop uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(barber_json(c, bp) order by c.position), '[]'::jsonb)
  from shops s join chairs c on c.shop_id = s.id left join barber_profiles bp on bp.chair_id = c.id
  where s.id = p_shop and coalesce(bp.active, true) and s.deleted_at is null and (
    s.owner_id = auth.uid() or (s.is_verified and is_shop_staff(s.id))
  )
$$;

revoke execute on function shop_public_preview(text), barber_public_preview(uuid), shop_barbers_preview(uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function shop_public_preview(text), barber_public_preview(uuid), shop_barbers_preview(uuid) to authenticated;
  end if;
end $$;
