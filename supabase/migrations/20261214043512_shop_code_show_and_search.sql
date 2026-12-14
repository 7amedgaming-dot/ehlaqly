-- shop code show and search (Admin 3.0 A3.4, owner 2026-12-14: customers see the code before booking)
--
-- The code is returned by shop_public (shop page), shops_search (customer search cards), admin_search (Ctrl+K)
-- and admin_shops. A search that is only a code (3–9 digits, Arabic ٠١٢٣ or English 0123) finds that shop wherever
-- it is, but only among shops customers may see: hidden, suspended, System Only, locked or deleted shops stay out.
-- The column itself stays without a browser grant: these functions are the only way to read it.
-- Each function is copied from its live version (scripts/db-map.cjs).

create or replace function digits_norm(p text) returns text
language sql immutable set search_path = public as $$
  select translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')
$$;
revoke all on function digits_norm(text) from public, anon, authenticated;

create or replace function shop_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'shop_code', s.shop_code, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'hours', s.hours, 'offer', s.offer,
    'photos', to_jsonb(s.photos), 'rating_avg', s.rating_avg, 'rating_count', s.rating_count, 'is_open', s.is_open,
    'grace_minutes', s.grace_minutes, 'loyalty10', s.loyalty10, 'google_place_id', s.google_place_id, 'badge', s.badge,
    'featured', coalesce(s.featured_until > now() and (s.featured_from is null or s.featured_from <= now()), false),
    'opens_at', case when s.is_open then null else shop_next_open(s.id) end,
    'bookable', shop_bookable(s.id),
    'bookings_paused_until', case when s.bookings_paused_until > now() then s.bookings_paused_until end, 'mode', shop_mode(s.id), 'home_service', s.home_service, 'chairs_count', (select count(*) from chairs where shop_id = s.id),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', coalesce(ss.display_name, c.name), 'duration_min', svc_minutes(s.id, c.key),
                                                              'price', svc_price(s, c.key), 'category', sg.category) order by c.sort)
                          from service_catalog c left join shop_services ss on ss.shop_id = s.id and ss.key = c.key
                          left join shop_service_categories sg on sg.shop_id = s.id and sg.key = c.key
                          where svc_offered(s.id, c.key)), '[]'::jsonb),
    'chairs', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'barber', ch.barber_name, 'status', ch.status, 'label', ch.label, 'off_reason', ch.off_reason) order by ch.position)
                        from chairs ch where ch.shop_id = s.id), '[]'::jsonb),
    -- true when customers can't see this shop yet: the page is the owner's preview
    'preview', not shop_bookable(s.id),
    'queue_len', s.queue_len, 'free_chairs', s.free_chairs,
    'pay', (select jsonb_build_object('vodafone', p.vodafone is not null, 'instapay', p.instapay is not null, 'card', p.card_pos or p.gateway_ready)
            from shop_pay_settings p where p.shop_id = s.id))
  from shops s
  where s.slug = p_slug and s.deleted_at is null
    and (shop_bookable(s.id) or is_shop_staff(s.id))
$$;

create or replace function shops_search(p_lat double precision default null, p_lng double precision default null,
                                        p_radius_km double precision default 5, p_q text default null,
                                        p_governorate text default null, p_city int default null, p_service text default null,
                                        p_limit int default 20, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare located boolean := p_lat is not null and p_lng is not null; r double precision; dlat double precision; dlng double precision;
        q text := nullif(trim(ar_norm(p_q)), ''); lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
        off int := least(greatest(coalesce(p_offset, 0), 0), 2000); total int; rows_ jsonb;
        -- a shop code (A3.4): 3–9 digits, Arabic or English, finds that one shop wherever it is
        q_code int := case when digits_norm(btrim(coalesce(p_q, ''))) ~ '^[0-9]{3,9}$' then digits_norm(btrim(p_q))::int end;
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
    select s.id, s.everywhere, s.rating_avg, s.rating_count, s.name, s.featured_until, s.featured_from, s.featured_order, s.shop_code,
      case when located and not s.everywhere then 6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
        + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))) end as km,
      coalesce(s.city_id, nearest_city(s.lat, s.lng)) as city
    from shops s
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
      and (not located or s.everywhere or s.shop_code = q_code)
      and (p_service is null or svc_offered(s.id, p_service))
    union all
    select s.id, s.everywhere, s.rating_avg, s.rating_count, s.name, s.featured_until, s.featured_from, s.featured_order, s.shop_code,
      case when located and not s.everywhere then 6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
        + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))) end as km,
      coalesce(s.city_id, nearest_city(s.lat, s.lng)) as city
    from shops s
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
      and located and not s.everywhere and s.shop_code is distinct from q_code and s.lat between p_lat - dlat and p_lat + dlat and s.lng between p_lng - dlng and p_lng + dlng
      and (p_service is null or svc_offered(s.id, p_service))
  ), hit as (
    select b.*, c.governorate as gov, c.name as city_name, g.name as gov_name
    from base b left join eg_cities c on c.id = b.city left join eg_governorates g on g.code = c.governorate
    where (b.shop_code = q_code or ((not located or b.everywhere or b.km <= r)
      and (p_governorate is null or c.governorate = p_governorate)
      and (p_city is null or b.city = p_city)))
      and (q is null or b.shop_code = q_code or position(q in ar_norm(concat_ws(' ', b.name, (select area from shops where id = b.id), g.name, c.name,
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
        || jsonb_build_object('shop_code', h.shop_code, 'distance_km', case when located and not h.everywhere then round(h.km::numeric, 2) end,
                              'governorate', h.gov, 'gov_name', h.gov_name, 'city', h.city, 'city_name', h.city_name,
                              'featured_order', case when h.featured_until > now() then h.featured_order end) as card
    from hit h
  ) x;
  return jsonb_build_object('located', located, 'radius', r, 'total', total, 'offset', off, 'shops', rows_);
end $$;

create or replace function admin_search(p_q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  q text := left(btrim(coalesce(p_q, '')), 80);
  digits text := regexp_replace(left(btrim(coalesce(p_q, '')), 80), '[^0-9]', '', 'g');
  is_id boolean := left(btrim(coalesce(p_q, '')), 80) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  phone_like boolean;
  q_code text := digits_norm(left(btrim(coalesce(p_q, '')), 80));
  out jsonb := '{}'::jsonb;
begin
  if platform_role(auth.uid()) is null then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if length(q) < 2 then return out; end if;
  phone_like := q ~ '^\+?[0-9 -]+$' and length(digits) >= 8;

  if platform_can('shops.read') then
    out := out || jsonb_build_object('shops', coalesce((select jsonb_agg(x) from (
      select s.id, s.shop_code, s.name, s.area, p.full_name as owner, s.deleted_at is not null as deleted
      from shops s left join profiles p on p.id = s.owner_id
      where not is_test_profile(s.owner_id)
        and ((is_id and s.id = q::uuid) or (q_code ~ '^[0-9]{3,9}$' and s.shop_code = q_code::int) or strpos(lower(s.name), lower(q)) > 0 or strpos(lower(coalesce(p.full_name, '')), lower(q)) > 0
             or (phone_like and booking_phone_key(p.phone) = booking_phone_key(regexp_replace(q, '[ -]', '', 'g'))))
      order by s.deleted_at is not null, s.created_at desc limit 8) x), '[]'::jsonb));
  end if;

  if platform_can('accounts.read') then
    out := out || jsonb_build_object('people', coalesce((select jsonb_agg(x) from (
      select p.id, p.full_name as name, p.role, nullif(right(p.phone, 4), '') as phone_last4
      from profiles p
      where p.deleted_at is null and p.role in ('customer', 'barber') and not is_test_profile(p.id)
        and ((is_id and p.id = q::uuid) or (length(q) >= 3 and strpos(lower(coalesce(p.full_name, '')), lower(q)) > 0)
             or (phone_like and booking_phone_key(p.phone) = booking_phone_key(regexp_replace(q, '[ -]', '', 'g'))))
      order by p.created_at desc limit 6) x), '[]'::jsonb));
  end if;

  if is_id and platform_can('bookings.read') then
    out := out || jsonb_build_object('bookings', coalesce((select jsonb_agg(x) from (
      select t.id, t.booking_no, t.status, s.name as shop, t.created_at
      from tickets t join shops s on s.id = t.shop_id
      where t.id = q::uuid or t.group_id = q::uuid
      order by t.created_at desc limit 6) x), '[]'::jsonb));
  end if;

  if platform_can('payments') then
    out := out || jsonb_build_object('payments', coalesce((select jsonb_agg(x) from (
      select i.id, i.number, i.egp, i.status, s.name as shop, i.created_at
      from invoices i join shops s on s.id = i.shop_id
      where (is_id and i.id = q::uuid) or (digits <> '' and length(digits) <= 12 and digits = q and i.number = digits::bigint)
         or (length(q) >= 4 and (lower(i.payer_ref) = lower(q) or i.payer = q))
      order by i.created_at desc limit 6) x), '[]'::jsonb));
  end if;

  if platform_can('support.tickets') then
    out := out || jsonb_build_object('tickets', coalesce((select jsonb_agg(x) from (
      select st.id, st.subject, st.status, st.updated_at
      from support_tickets st
      where (is_id and st.id = q::uuid) or (length(q) >= 3 and strpos(lower(st.subject), lower(q)) > 0)
      order by st.updated_at desc limit 6) x), '[]'::jsonb));
  end if;
  return out;
end $$;

create or replace function admin_shops(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || trim(coalesce(p_q, '')) || '%';
        q_code text := digits_norm(trim(coalesce(p_q, '')));
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'deleted_at') is not null, (x->>'created_at') desc) from (
    select jsonb_build_object('id', s.id, 'shop_code', s.shop_code, 'name', s.name, 'slug', s.slug, 'area', s.area, 'is_verified', s.is_verified,
             'everywhere', s.everywhere, 'badge', s.badge,
             'admin_hidden', s.admin_hidden, 'admin_suspended', s.admin_suspended, 'is_open', s.is_open, 'state', sub_state(s.id),
             'featured_until', case when s.featured_until > now() then s.featured_until end,
             'featured_start_day', (s.featured_from at time zone 'Africa/Cairo')::date,
             'featured_end_day', case when s.featured_until > now() then ((s.featured_until - interval '1 microsecond') at time zone 'Africa/Cairo')::date end,
             'featured_order', s.featured_order,
             'plan', pl.name, 'plan_key', su.plan, 'main_shop_id', s.main_shop_id,
             'plan_limits', jsonb_build_object('max_staff', pl.max_staff, 'max_chairs', pl.max_chairs, 'monthly_tickets', pl.monthly_tickets),
             'overrides', case when o.shop_id is null then null else jsonb_build_object('max_staff', o.max_staff, 'max_chairs', o.max_chairs,
               'monthly_tickets', o.monthly_tickets, 'reason', o.reason, 'updated_at', o.updated_at) end,
             'owner', p.full_name, 'phone', p.phone,
             -- a real address only: not the phone sign-in or a deleted login; else the recovery e-mail
             'email', coalesce((select lower(to_jsonb(au) ->> 'email') from auth.users au where au.id = s.owner_id
                                  and (to_jsonb(au) ->> 'email') !~* '@(phone|deleted)\.ehlaqly\.app$'),
                               (select r.email from recovery_emails r where r.user_id = s.owner_id)), 'created_at', s.created_at, 'deleted_at', s.deleted_at,
             'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
             'bookings_30d', (select count(*) from tickets t where t.shop_id = s.id and t.source = 'app' and t.created_at > now() - interval '30 days'),
             'used', coalesce(u.tickets, 0), 'limit', coalesce(o.monthly_tickets, pl.monthly_tickets),
             'usage_pct', case when coalesce(o.monthly_tickets, pl.monthly_tickets) is null then null
                               else round(coalesce(u.tickets, 0) * 100.0 / coalesce(o.monthly_tickets, pl.monthly_tickets))::int end) as x
    from shops s left join profiles p on p.id = s.owner_id
         left join subscriptions su on su.shop_id = s.id left join plans pl on pl.key = su.plan
         left join shop_plan_overrides o on o.shop_id = s.id
         left join shop_usage u on u.shop_id = s.id and u.month = month_key(now())
    where ((q_code ~ '^[0-9]{3,9}$' and s.shop_code = q_code::int) or s.name ilike q or s.area ilike q or coalesce(p.phone, '') ilike q or coalesce(p.full_name, '') ilike q)
      and not is_test_profile(s.owner_id)
    order by s.deleted_at is not null, s.created_at desc limit 200) y), '[]'::jsonb);
end $$;
