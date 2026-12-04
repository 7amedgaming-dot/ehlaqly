-- R25.4: Cairo dates are inclusive in the editor. Keep existing scheduled ends and older clients.
alter table shops add column featured_from timestamptz;
alter table shops add column featured_order int not null default 100 check (featured_order between 1 and 999);

create function admin_schedule_featured(p_shop uuid, p_start date, p_end date, p_order int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('listings') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if (p_start is null) <> (p_end is null) or (p_end is not null and
    (p_end < p_start or p_end < (now() at time zone 'Africa/Cairo')::date or p_end - p_start > 365 or
     p_order is null or p_order not between 1 and 999)) then
    raise exception 'راجع بداية ونهاية التمييز والترتيب.' using errcode = 'P0001';
  end if;
  update shops set
    featured_from = p_start::timestamp at time zone 'Africa/Cairo',
    featured_until = (p_end + 1)::timestamp at time zone 'Africa/Cairo',
    featured_order = case when p_start is null then 100 else p_order end
  where id = p_shop and deleted_at is null;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
end $$;
revoke all on function admin_schedule_featured(uuid,date,date,int) from public, anon;
grant execute on function admin_schedule_featured(uuid,date,date,int) to authenticated;

create or replace function admin_set_featured(p_shop uuid, p_days int) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare until timestamptz;
begin
  if not platform_can('listings') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_days is not null and (p_days < 0 or p_days > 366) then
    raise exception 'المدة لازم تكون من 0 لـ 366 يوم.' using errcode = 'P0001';
  end if;
  until := case when coalesce(p_days, 0) = 0 then null else now() + make_interval(days => p_days) end;
  update shops set featured_until = until, featured_from = null, featured_order = 100 where id = p_shop and deleted_at is null;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  return until;
end $$;

create or replace function admin_shops(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || trim(coalesce(p_q, '')) || '%';
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'deleted_at') is not null, (x->>'created_at') desc) from (
    select jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'area', s.area, 'is_verified', s.is_verified,
             'everywhere', s.everywhere, 'badge', s.badge, 'is_open', s.is_open, 'state', sub_state(s.id),
             'featured_until', case when s.featured_until > now() then s.featured_until end,
             'featured_start_day', (s.featured_from at time zone 'Africa/Cairo')::date,
             'featured_end_day', case when s.featured_until > now() then ((s.featured_until - interval '1 microsecond') at time zone 'Africa/Cairo')::date end,
             'featured_order', s.featured_order,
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

create or replace function nearby_shops(p_lat double precision, p_lng double precision, p_radius_km double precision default 5)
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
    coalesce(s.featured_until > now() and (s.featured_from is null or s.featured_from <= now()), false),
    case when s.is_open then null else shop_next_open(s.id) end
  from shops s, box
  where s.is_verified and shop_listed(s.id)
    and sub_state(s.id) in ('trial', 'active', 'grace')
    and (s.everywhere or (s.lat between p_lat - box.dlat and p_lat + box.dlat
                          and s.lng between p_lng - box.dlng and p_lng + box.dlng))
  order by s.everywhere desc, distance_km
  limit 100;
$$;

create or replace function shop_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'hours', s.hours, 'offer', s.offer,
    'photos', to_jsonb(s.photos), 'rating_avg', s.rating_avg, 'rating_count', s.rating_count, 'is_open', s.is_open,
    'grace_minutes', s.grace_minutes, 'loyalty10', s.loyalty10, 'google_place_id', s.google_place_id, 'badge', s.badge,
    'featured', coalesce(s.featured_until > now() and (s.featured_from is null or s.featured_from <= now()), false),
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

-- Return only the existing public rows with an active shop's display order.
create function nearby_shops_ranked(p_lat double precision, p_lng double precision, p_radius_km double precision default 5)
returns setof jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(n) || jsonb_build_object('featured_order', case when n.featured then s.featured_order end)
  from nearby_shops(p_lat, p_lng, p_radius_km) n join shops s on s.id = n.id
  order by n.everywhere desc, n.distance_km, n.id
$$;
revoke all on function nearby_shops_ranked(double precision,double precision,double precision) from public;
grant execute on function nearby_shops_ranked(double precision,double precision,double precision) to anon, authenticated;
