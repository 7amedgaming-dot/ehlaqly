-- Text search called svc_offered() for every shop and every service (about 110 of 190 ms with 135 shops), growing with each new shop.
-- live version: 20261223160523_english_city_names.sql; only the services part of the searched text changes, with the same result.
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
    select s.id, s.everywhere, s.rating_avg, s.rating_count, s.name, s.featured_until, s.featured_from, s.featured_order, s.shop_code, s.explicit_services,
      case when located and not s.everywhere then 6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
        + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))) end as km,
      coalesce(s.city_id, nearest_city(s.lat, s.lng)) as city
    from shops s
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
      and (not located or s.everywhere or s.shop_code = q_code)
      and (p_service is null or svc_offered(s.id, p_service))
    union all
    select s.id, s.everywhere, s.rating_avg, s.rating_count, s.name, s.featured_until, s.featured_from, s.featured_order, s.shop_code, s.explicit_services,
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
      and (q is null or b.shop_code = q_code or position(q in ar_norm(concat_ws(' ', b.name, (select area from shops where id = b.id), g.name, c.name, g.name_en, c.name_en,
            -- the rule of svc_offered(), with its per-shop part (std) asked once instead of once per service
            (select string_agg(coalesce(ss.display_name, sc.name), ' ')
             from (select not coalesce(b.explicit_services, false) and not exists (
                     select 1 from shop_services x join service_catalog g on g.key = x.key and g.shop_id is null where x.shop_id = b.id) as std) d
             cross join service_catalog sc
             left join shop_services ss on ss.shop_id = b.id and ss.key = sc.key
             where (sc.shop_id is null and (d.std or ss.active)) or (sc.shop_id = b.id and ss.active))))) > 0)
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
