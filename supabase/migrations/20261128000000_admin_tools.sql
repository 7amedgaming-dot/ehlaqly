-- Admin tools on real data: the numbers dashboard, a searchable list of ALL shops, the «موثّق» badge
-- (the team visited or called the shop), review moderation and payment history.

alter table shops add column if not exists badge boolean not null default false;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant select (badge) on public.shops to anon, authenticated;   -- browser roles read listed columns only
  end if;
end $$;

/** Admin: the business at a glance for the last p_days days (default 14). */
create or replace function admin_stats(p_days int default 14) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d int := least(greatest(coalesce(p_days, 14), 1), 90); since timestamptz;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  since := now() - make_interval(days => d);
  return jsonb_build_object(
    'days', d,
    'shops', (select count(*) from shops),
    'shops_live', (select count(*) from shops s where s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace')),
    'shops_pending', (select count(*) from shops where not is_verified),
    'shops_trial', (select count(*) from subscriptions where status = 'trial' and trial_ends_at > now()),
    'shops_paying', (select count(*) from subscriptions where status = 'active' and period_end > now()),
    'shops_new', (select count(*) from shops where created_at > since),
    'customers', (select count(*) from profiles where role = 'customer'),
    'customers_new', (select count(*) from profiles where role = 'customer' and created_at > since),
    'bookings', (select count(*) from tickets where source = 'app' and created_at > since),
    'accepted', (select count(*) from tickets where source = 'app' and created_at > since and status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show')),
    'rejected', (select count(*) from tickets where source = 'app' and created_at > since and status in ('rejected', 'expired')),
    'finished', (select count(*) from tickets where created_at > since and status in ('done', 'paid')),
    'no_shows', (select count(*) from tickets where created_at > since and status = 'no_show'),
    'home_requests', (select count(*) from home_requests where created_at > since),
    'revenue_month_egp', (select coalesce(sum(egp), 0) from invoices where status = 'paid' and settled_at >= date_trunc('month', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo'),
    'revenue_period_egp', (select coalesce(sum(egp), 0) from invoices where status = 'paid' and settled_at > since),
    'payments_waiting', (select count(*) from invoices where status = 'pending' and submitted_at is not null),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'bookings', b, 'finished', f) order by day) from (
        select (created_at at time zone 'Africa/Cairo')::date as day, count(*) filter (where source = 'app') as b,
               count(*) filter (where status in ('done', 'paid')) as f
        from tickets where created_at > since group by 1) x), '[]'::jsonb),
    'by_area', coalesce((select jsonb_agg(jsonb_build_object('area', area, 'n', n) order by n desc) from (
        select coalesce(nullif(split_part(area, '،', 1), ''), 'من غير منطقة') as area, count(*) as n from shops where is_verified group by 1 order by 2 desc limit 10) x), '[]'::jsonb)
  );
end $$;

/** Admin: every shop, searchable by name, area or owner phone. */
create or replace function admin_shops(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || trim(coalesce(p_q, '')) || '%';
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'created_at') desc) from (
    select jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'area', s.area, 'is_verified', s.is_verified,
             'everywhere', s.everywhere, 'badge', s.badge, 'is_open', s.is_open, 'state', sub_state(s.id),
             'plan', pl.name, 'owner', p.full_name, 'phone', p.phone, 'created_at', s.created_at,
             'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
             'bookings_30d', (select count(*) from tickets t where t.shop_id = s.id and t.source = 'app' and t.created_at > now() - interval '30 days')) as x
    from shops s left join profiles p on p.id = s.owner_id
         left join subscriptions su on su.shop_id = s.id left join plans pl on pl.key = su.plan
    where s.name ilike q or s.area ilike q or coalesce(p.phone, '') ilike q or coalesce(p.full_name, '') ilike q
    order by s.created_at desc limit 200) y), '[]'::jsonb);
end $$;

create or replace function admin_set_badge(p_shop uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  update shops set badge = coalesce(p_on, false) where id = p_shop;
end $$;

/** Admin: latest reviews across all shops (to hide abusive or fake ones). */
create or replace function admin_reviews(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('ticket_id', r.ticket_id, 'shop', s.name, 'stars', r.stars, 'comment', r.comment, 'reply', r.reply,
             'hidden', r.hidden, 'at', r.created_at, 'name', coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'زبون')) as x
    from reviews r join shops s on s.id = r.shop_id left join profiles p on p.id = r.customer_id
    order by r.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) y), '[]'::jsonb);
end $$;

/** Admin: confirmed and rejected subscription payments. */
create or replace function admin_payment_history(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('id', i.id, 'shop', s.name, 'plan', p.name, 'cycle', i.cycle, 'egp', i.egp, 'method', i.provider,
             'status', i.status, 'payer', i.payer, 'ref', i.payer_ref, 'reason', i.reject_reason, 'at', coalesce(i.settled_at, i.created_at)) as x
    from invoices i join shops s on s.id = i.shop_id join plans p on p.key = i.plan
    where i.status in ('paid', 'failed')
    order by coalesce(i.settled_at, i.created_at) desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) y), '[]'::jsonb);
end $$;

-- Customers see the badge: on the shop page and in the nearby list.
create or replace function shop_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'hours', s.hours, 'offer', s.offer,
    'photos', to_jsonb(s.photos), 'rating_avg', s.rating_avg, 'rating_count', s.rating_count, 'is_open', s.is_open,
    'grace_minutes', s.grace_minutes, 'loyalty10', s.loyalty10, 'google_place_id', s.google_place_id, 'badge', s.badge,
    'bookable', shop_bookable(s.id), 'mode', shop_mode(s.id), 'home_service', s.home_service, 'chairs_count', (select count(*) from chairs where shop_id = s.id),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'duration_min', c.duration_min,
                                                              'price', svc_price(s, c.key)) order by c.sort)
                          from service_catalog c where svc_offered(s.id, c.key)), '[]'::jsonb),
    'chairs', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'barber', ch.barber_name, 'status', ch.status) order by ch.position)
                        from chairs ch where ch.shop_id = s.id), '[]'::jsonb),
    'queue_len', s.queue_len, 'free_chairs', s.free_chairs,
    'pay', (select jsonb_build_object('vodafone', p.vodafone is not null, 'instapay', p.instapay is not null, 'card', p.card_pos or p.gateway_ready)
            from shop_pay_settings p where p.shop_id = s.id))
  from shops s
  where s.slug = p_slug and s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace')
$$;

drop function if exists nearby_shops(double precision, double precision, double precision);
create or replace function nearby_shops(p_lat double precision, p_lng double precision, p_radius_km double precision default 5)
returns table (id uuid, slug text, name text, area text, lat double precision, lng double precision, distance_km double precision,
               rating_avg numeric, rating_count int, is_open boolean, queue_len int, free_chairs int, chairs int,
               photo text, offer text, hours text, min_price int, google_place_id text, everywhere boolean, badge boolean)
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
    s.google_place_id, s.everywhere, s.badge
  from shops s, box
  where s.is_verified
    and sub_state(s.id) in ('trial', 'active', 'grace')
    and (s.everywhere or (s.lat between p_lat - box.dlat and p_lat + box.dlat
                          and s.lng between p_lng - box.dlng and p_lng + box.dlng))
  order by s.everywhere desc, distance_km
  limit 100;
$$;
