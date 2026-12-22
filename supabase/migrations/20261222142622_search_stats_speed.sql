-- L04-13: measured on an isolated database (2,000 shops, 100,000 bookings).
--  * shops_search built the card of every matching shop, then sent one page. It now builds that page only.
--  * admin_stats asked is_test_shop() for every booking. It now reads the test shops once.
-- Same answers, checked old against new. Bodies are the live ones apart from that.

CREATE OR REPLACE FUNCTION public.admin_stats(p_days integer DEFAULT 14)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d int := least(greatest(coalesce(p_days, 14), 1), 90); since timestamptz;
        test_shops uuid[] := array(select s.id from shops s where is_test_profile(s.owner_id));  -- once, not per ticket
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  since := now() - make_interval(days => d);
  return jsonb_build_object(
    'days', d,
    'shops', (select count(*) from shops s where deleted_at is null and coalesce(s.id <> all(test_shops), true)),
    'shops_live', (select count(*) from shops s where s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace') and coalesce(s.id <> all(test_shops), true)),
    'shops_pending', (select count(*) from shops s where not is_verified and deleted_at is null and coalesce(s.id <> all(test_shops), true)),
    'shops_trial', (select count(*) from subscriptions su join shops s on s.id = su.shop_id
                    where su.status = 'trial' and su.trial_ends_at > now() and s.deleted_at is null and coalesce(s.id <> all(test_shops), true)),
    'shops_paying', (select count(*) from subscriptions su where status = 'active' and period_end > now() and coalesce(su.shop_id <> all(test_shops), true)),
    'shops_new', (select count(*) from shops s where created_at > since and deleted_at is null and coalesce(s.id <> all(test_shops), true)),
    'customers', (select count(*) from profiles p where role = 'customer' and deleted_at is null and not is_test_profile(p.id)),
    'customers_new', (select count(*) from profiles p where role = 'customer' and created_at > since and deleted_at is null and not is_test_profile(p.id)),
    'bookings', (select count(*) from tickets t where source = 'app' and created_at > since and coalesce(t.shop_id <> all(test_shops), true)),
    'accepted', (select count(*) from tickets t where source = 'app' and created_at > since and status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show') and coalesce(t.shop_id <> all(test_shops), true)),
    'rejected', (select count(*) from tickets t where source = 'app' and created_at > since and status in ('rejected', 'expired') and coalesce(t.shop_id <> all(test_shops), true)),
    'finished', (select count(*) from tickets t where created_at > since and status in ('done', 'paid') and coalesce(t.shop_id <> all(test_shops), true)),
    'no_shows', (select count(*) from tickets t where created_at > since and status = 'no_show' and coalesce(t.shop_id <> all(test_shops), true)),
    'home_requests', (select count(*) from home_requests where created_at > since),
    'revenue_month_egp', (select coalesce(sum(egp), 0) from invoices i where status = 'paid' and settled_at >= date_trunc('month', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo' and coalesce(i.shop_id <> all(test_shops), true)),
    'revenue_period_egp', (select coalesce(sum(egp), 0) from invoices i where status = 'paid' and settled_at > since and coalesce(i.shop_id <> all(test_shops), true)),
    'payments_waiting', (select count(*) from invoices i where status = 'pending' and submitted_at is not null and coalesce(i.shop_id <> all(test_shops), true)),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'bookings', b, 'finished', f) order by day) from (
        select (created_at at time zone 'Africa/Cairo')::date as day, count(*) filter (where source = 'app') as b,
               count(*) filter (where status in ('done', 'paid')) as f
        from tickets t where created_at > since and coalesce(t.shop_id <> all(test_shops), true) group by 1) x), '[]'::jsonb),
    'by_area', coalesce((select jsonb_agg(jsonb_build_object('area', area, 'n', n) order by n desc) from (
        select coalesce(nullif(split_part(area, '،', 1), ''), 'من غير منطقة') as area, count(*) as n from shops s
        where is_verified and coalesce(s.id <> all(test_shops), true) group by 1 order by 2 desc limit 10) x), '[]'::jsonb)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.admin_stats(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  span int;
  start_at timestamptz;
  end_at timestamptz;
  prior_start timestamptz;
  prior_end timestamptz;
  result jsonb;
  current_metrics jsonb;
  previous_metrics jsonb;
  bucket_unit text;
  bucket_step interval;
  bucket_from date;
  bucket_to date;
  first_day date;
  test_shops uuid[] := array(select s.id from shops s where is_test_profile(s.owner_id));  -- once, not per ticket
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_from is null or p_to is null or p_from > p_to
     or p_to > (now() at time zone 'Africa/Cairo')::date then
    raise exception 'الفترة غير صالحة.' using errcode = '22023';
  end if;
  span := p_to - p_from + 1;
  start_at := p_from::timestamp at time zone 'Africa/Cairo';
  end_at := (p_to + 1)::timestamp at time zone 'Africa/Cairo';
  prior_start := (p_from - span)::timestamp at time zone 'Africa/Cairo';
  prior_end := start_at;
  bucket_unit := case when span <= 45 then 'day' when span <= 366 then 'week' else 'month' end;
  bucket_step := case bucket_unit when 'day' then interval '1 day' when 'week' then interval '1 week' else interval '1 month' end;
  bucket_from := case bucket_unit when 'day' then p_from when 'week' then date_trunc('week', p_from)::date else date_trunc('month', p_from)::date end;
  bucket_to := case bucket_unit when 'day' then p_to when 'week' then date_trunc('week', p_to)::date else date_trunc('month', p_to)::date end;
  -- «كل الوقت» starts in 1900: draw buckets only from the first real record, not 1,500 empty months.
  select least((select min(created_at) from shops), (select min(created_at) from tickets)) at time zone 'Africa/Cairo'
    into first_day;
  if first_day is not null and first_day > bucket_from then
    bucket_from := case bucket_unit when 'day' then first_day when 'week' then date_trunc('week', first_day)::date else date_trunc('month', first_day)::date end;
    if bucket_from > bucket_to then bucket_from := bucket_to; end if;
  end if;

  -- Preserve the established snapshot metrics and replace the range-dependent fields below.
  result := admin_stats(least(span, 90));
  select jsonb_build_object(
    'shops_new', (select count(*) from shops s where s.created_at >= start_at and s.created_at < end_at and s.deleted_at is null and coalesce(s.id <> all(test_shops), true)),
    'customers_new', (select count(*) from profiles p where p.role = 'customer' and p.created_at >= start_at and p.created_at < end_at and p.deleted_at is null and not is_test_profile(p.id)),
    'bookings', (select count(*) from tickets t where t.source = 'app' and t.created_at >= start_at and t.created_at < end_at and coalesce(t.shop_id <> all(test_shops), true)),
    'accepted', (select count(*) from tickets t where t.source = 'app' and t.created_at >= start_at and t.created_at < end_at and t.status in ('booked','queued','called','serving','done','paid','no_show') and coalesce(t.shop_id <> all(test_shops), true)),
    'rejected', (select count(*) from tickets t where t.source = 'app' and t.created_at >= start_at and t.created_at < end_at and t.status in ('rejected','expired') and coalesce(t.shop_id <> all(test_shops), true)),
    'finished', (select count(*) from tickets t where t.created_at >= start_at and t.created_at < end_at and t.status in ('done','paid') and coalesce(t.shop_id <> all(test_shops), true)),
    'no_shows', (select count(*) from tickets t where t.created_at >= start_at and t.created_at < end_at and t.status = 'no_show' and coalesce(t.shop_id <> all(test_shops), true)),
    'home_requests', (select count(*) from home_requests h where h.created_at >= start_at and h.created_at < end_at),
    'revenue_period_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'paid' and i.settled_at >= start_at and i.settled_at < end_at and coalesce(i.shop_id <> all(test_shops), true)),
    'platform_collected_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'paid' and i.settled_at >= start_at and i.settled_at < end_at and coalesce(i.shop_id <> all(test_shops), true)),
    'platform_expected_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'pending' and i.created_at >= start_at and i.created_at < end_at and coalesce(i.shop_id <> all(test_shops), true)),
    'platform_waiting_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'pending' and i.submitted_at is not null and i.created_at >= start_at and i.created_at < end_at and coalesce(i.shop_id <> all(test_shops), true)),
    'shop_sales_egp', (select coalesce(sum(r.total),0) from receipts r where r.voided_at is null and r.created_at >= start_at and r.created_at < end_at and coalesce(r.shop_id <> all(test_shops), true))
  ) into current_metrics;
  select jsonb_build_object(
    'shops_new', (select count(*) from shops s where s.created_at >= prior_start and s.created_at < prior_end and s.deleted_at is null and coalesce(s.id <> all(test_shops), true)),
    'customers_new', (select count(*) from profiles p where p.role = 'customer' and p.created_at >= prior_start and p.created_at < prior_end and p.deleted_at is null and not is_test_profile(p.id)),
    'bookings', (select count(*) from tickets t where t.source = 'app' and t.created_at >= prior_start and t.created_at < prior_end and coalesce(t.shop_id <> all(test_shops), true)),
    'accepted', (select count(*) from tickets t where t.source = 'app' and t.created_at >= prior_start and t.created_at < prior_end and t.status in ('booked','queued','called','serving','done','paid','no_show') and coalesce(t.shop_id <> all(test_shops), true)),
    'rejected', (select count(*) from tickets t where t.source = 'app' and t.created_at >= prior_start and t.created_at < prior_end and t.status in ('rejected','expired') and coalesce(t.shop_id <> all(test_shops), true)),
    'finished', (select count(*) from tickets t where t.created_at >= prior_start and t.created_at < prior_end and t.status in ('done','paid') and coalesce(t.shop_id <> all(test_shops), true)),
    'no_shows', (select count(*) from tickets t where t.created_at >= prior_start and t.created_at < prior_end and t.status = 'no_show' and coalesce(t.shop_id <> all(test_shops), true)),
    'home_requests', (select count(*) from home_requests h where h.created_at >= prior_start and h.created_at < prior_end),
    'revenue_period_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'paid' and i.settled_at >= prior_start and i.settled_at < prior_end and coalesce(i.shop_id <> all(test_shops), true)),
    'platform_collected_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'paid' and i.settled_at >= prior_start and i.settled_at < prior_end and coalesce(i.shop_id <> all(test_shops), true)),
    'platform_expected_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'pending' and i.created_at >= prior_start and i.created_at < prior_end and coalesce(i.shop_id <> all(test_shops), true)),
    'platform_waiting_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'pending' and i.submitted_at is not null and i.created_at >= prior_start and i.created_at < prior_end and coalesce(i.shop_id <> all(test_shops), true)),
    'shop_sales_egp', (select coalesce(sum(r.total),0) from receipts r where r.voided_at is null and r.created_at >= prior_start and r.created_at < prior_end and coalesce(r.shop_id <> all(test_shops), true))
  ) into previous_metrics;

  result := result || current_metrics || jsonb_build_object(
    'days', span, 'bucket', bucket_unit, 'from', p_from, 'to', p_to, 'previous', previous_metrics,
    'by_period', coalesce((select jsonb_agg(jsonb_build_object('period', bucket, 'day', bucket, 'bookings', bookings, 'finished', finished) order by bucket)
      from (select gs.bucket::date as bucket,
                   count(t.id) filter (where t.source = 'app') as bookings,
                   count(t.id) filter (where t.status in ('done','paid')) as finished
            from generate_series(bucket_from::timestamp, bucket_to::timestamp, bucket_step) gs(bucket)
            left join tickets t on t.created_at >= start_at and t.created_at < end_at and coalesce(t.shop_id <> all(test_shops), true)
              and case bucket_unit when 'day' then (t.created_at at time zone 'Africa/Cairo')::date
                    when 'week' then date_trunc('week', t.created_at at time zone 'Africa/Cairo')::date
                    else date_trunc('month', t.created_at at time zone 'Africa/Cairo')::date end = gs.bucket::date
            group by gs.bucket) grouped), '[]'::jsonb)
  );
  result := jsonb_set(result, '{by_day}', result->'by_period', true);
  return result;
end $function$;

CREATE OR REPLACE FUNCTION public.shops_search(p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_radius_km double precision DEFAULT 5, p_q text DEFAULT NULL::text, p_governorate text DEFAULT NULL::text, p_city integer DEFAULT NULL::integer, p_service text DEFAULT NULL::text, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  ), ranked as (
    select h.*, row_number() over (order by h.everywhere desc, case when located then h.km end,
                                    (h.featured_until > now() and (h.featured_from is null or h.featured_from <= now())) desc nulls last,
                                    h.rating_avg desc nulls last, h.name, h.id) as rn
    from hit h
  )
  -- the card is the expensive part: build it only for the page that is sent
  select (select count(*)::int from ranked), coalesce((
    select jsonb_agg((select to_jsonb(n) - 'distance_km' from nearby_shops_card(h.id) n)
        || jsonb_build_object('shop_code', h.shop_code, 'distance_km', case when located and not h.everywhere then round(h.km::numeric, 2) end,
                              'governorate', h.gov, 'gov_name', h.gov_name, 'city', h.city, 'city_name', h.city_name,
                              'featured_order', case when h.featured_until > now() then h.featured_order end) order by h.rn)
    from ranked h where h.rn > off and h.rn <= off + lim), '[]')
  into total, rows_;
  return jsonb_build_object('located', located, 'radius', r, 'total', total, 'offset', off, 'shops', rows_);
end $function$;
