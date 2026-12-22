-- L03-06: the rest of the functions that still answered a signed-out, suspended or deleted account (see 20261222135029).
-- Reads answer empty; the three that write raise session_ended. Each body is the live one plus the session check.
-- Left open on purpose: faq_miss, app_flags, banners_now and is_anonymous (public answers), and push_unsubscribe
-- (it only removes the caller's own device, which a signed-out device must still be able to do).

CREATE OR REPLACE FUNCTION public.booking_chat_member(p_group uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select session_alive() and exists (select 1 from booking_chat_access(p_group, auth.uid()))
$function$;

CREATE OR REPLACE FUNCTION public.my_staff_shop_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select s.id from shops s where s.owner_id = auth.uid() and s.deleted_at is null and session_alive()
  union
  select c.shop_id from chairs c join shops s on s.id = c.shop_id where c.profile_id = auth.uid() and s.deleted_at is null and session_alive()
$function$;

CREATE OR REPLACE FUNCTION public.my_owned_shop_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select s.id from shops s where s.owner_id = auth.uid() and s.deleted_at is null and session_alive()
$function$;

CREATE OR REPLACE FUNCTION public.booking_ticket_info(p_group uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('name', s.name, 'shop_code', s.shop_code, 'slug', s.slug, 'area', s.area, 'lat', s.lat, 'lng', s.lng,
      'phone', case when not a.staff and s.share_contact_after_booking and exists (
        select 1 from tickets t where t.group_id = p_group and t.shop_id = s.id and t.customer_id = a.customer_id
          and t.status in ('booked','queued','called','serving')) then s.contact_phone end,
      'chat_open', a.chat_open)
  from booking_chat_access(p_group, auth.uid()) a join shops s on s.id = a.shop_id
  where session_alive()
$function$;

CREATE OR REPLACE FUNCTION public.join_qr(p_shop uuid, p_name text, p_phone text DEFAULT NULL::text, p_service text DEFAULT 'hair'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s shops; t tickets; no_ int; u uuid := auth.uid();
begin
  perform require_live_session();
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسمك عشان الحلاق يناديك بيه.' using errcode = 'P0001'; end if;
  if p_phone is not null and p_phone <> '' and p_phone !~ '^01[0125][0-9]{8}$' then raise exception 'رقم الموبايل مش مظبوط.' using errcode = 'P0001'; end if;
  s := lock_shop(p_shop);
  if not s.is_verified or not s.is_open then raise exception 'المحل مش بياخد دور دلوقتي.' using errcode = 'P0001'; end if;
  if not svc_offered(p_shop, p_service) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
  if take_tickets(p_shop, 1) is not null then
    raise exception 'المحل ده مش بياخد دور جديد من الـ QR دلوقتي. كلّم الحلاق.' using errcode = 'P0001';
  end if;
  update shops set next_ticket_no = next_ticket_no + 1 where id = p_shop returning next_ticket_no - 1 into no_;
  insert into tickets (shop_id, customer_id, no, name, phone, source, services, duration_min, price, queue_pos, checked_in)
  values (p_shop, u, no_, left(trim(p_name), 40), nullif(p_phone, ''), 'qr', array[p_service],
          (select duration_min from service_catalog where key = p_service), svc_price(s, p_service),
          (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = p_shop), true)
  returning * into t;
  perform settle_shop(p_shop, now());
  return jsonb_build_object('ticket_id', t.id, 'no', t.no,
    'wait_min', coalesce((select ceil(start_min)::int from shop_estimate(p_shop) where ticket_id = t.id), 0));
end $function$;

CREATE OR REPLACE FUNCTION public.listing_request(p_listing uuid, p_kind text, p_name text, p_phone text, p_note text DEFAULT ''::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform require_live_session();
  if p_kind not in ('claim', 'remove') then raise exception 'نوع الطلب مش مظبوط.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسمك.' using errcode = 'P0001'; end if;
  if coalesce(p_phone, '') !~ '^01[0125][0-9]{8}$' then raise exception 'رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.' using errcode = 'P0001'; end if;
  if not exists (select 1 from listings where id = p_listing) then raise exception 'المحل ده مش موجود.' using errcode = 'P0001'; end if;
  if (select count(*) from listing_requests where phone = p_phone and handled_at is null) >= 3 then
    raise exception 'عندك طلبات لسه بنراجعها. هنكلمك قريب.' using errcode = 'P0001';
  end if;
  insert into listing_requests (listing_id, kind, name, phone, note, requested_by)
  values (p_listing, p_kind, trim(p_name), p_phone, left(coalesce(p_note, ''), 300), auth.uid());
end $function$;

CREATE OR REPLACE FUNCTION public.my_favorite_ids()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'shops', coalesce((select jsonb_agg(shop_id) from favorites where customer_id = auth.uid() and session_alive() and chair_id is null), '[]'::jsonb),
    'chairs', coalesce((select jsonb_agg(chair_id) from favorites where customer_id = auth.uid() and session_alive() and chair_id is not null), '[]'::jsonb))
$function$;

CREATE OR REPLACE FUNCTION public.my_favorites()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'shop_id', s.id, 'slug', s.slug, 'shop', s.name, 'area', s.area, 'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
      'is_open', s.is_open, 'photo', s.photos[1], 'chair_id', f.chair_id, 'barber', c.barber_name, 'barber_photo', bp.photo_url,
      'available', shop_visible(s.id) and (c.id is null or coalesce(bp.active, true)))
    order by f.created_at desc), '[]'::jsonb)
  from favorites f join shops s on s.id = f.shop_id
  left join chairs c on c.id = f.chair_id left join barber_profiles bp on bp.chair_id = c.id
  where f.customer_id = auth.uid() and session_alive()
$function$;

CREATE OR REPLACE FUNCTION public.my_loyalty()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('shop', s.name, 'slug', s.slug, 'visits', v.n, 'stamps', v.n % s.loyalty_every,
                                               'free_next', v.n % s.loyalty_every = s.loyalty_every - 1,
                                               'every', s.loyalty_every, 'reward', s.loyalty_reward, 'value', s.loyalty_value)
                            order by v.last desc), '[]'::jsonb)
  from (select shop_id, count(*)::int n, max(finished_at) last from tickets
        where customer_id = auth.uid() and session_alive() and status in ('done', 'paid') group by shop_id) v
  join shops s on s.id = v.shop_id
  where s.loyalty10
$function$;

CREATE OR REPLACE FUNCTION public.my_recovery_email()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select regexp_replace(email, '^(.)[^@]*', '\1***') from recovery_emails where user_id = auth.uid() and session_alive()
$function$;

CREATE OR REPLACE FUNCTION public.my_review(p_ticket uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('stars', r.stars, 'tags', to_jsonb(r.tags), 'comment', r.comment, 'at', r.created_at,
                            'edited_at', r.edited_at, 'can_edit', r.created_at >= now() - interval '30 days')
  from reviews r where r.ticket_id = p_ticket and r.customer_id = auth.uid() and session_alive()
$function$;

CREATE OR REPLACE FUNCTION public.my_settings()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select prefs from user_settings where user_id = auth.uid() and session_alive()), '{}'::jsonb);
$function$;

CREATE OR REPLACE FUNCTION public.my_shop_join_requests()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'shop', s.name, 'status',
    case when r.status = 'pending' and r.created_at <= now() - interval '7 days' then 'expired' else r.status end)
    order by r.created_at desc), '[]'::jsonb)
  from (select * from shop_join_requests where applicant_id = auth.uid() and session_alive() order by created_at desc limit 10) r
  join shops s on s.id = r.shop_id and s.deleted_at is null
$function$;

CREATE OR REPLACE FUNCTION public.my_terms_status()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('required', r->>'version', 'summary', r->>'summary', 'accepted', p.terms_version,
                            'needs', p.id is not null and p.deleted_at is null and coalesce(p.terms_version, '') < (r->>'version'))
  from (select terms_required() r) x left join profiles p on p.id = auth.uid() and session_alive()
$function$;

CREATE OR REPLACE FUNCTION public.my_unrated()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('ticket_id', t.id, 'shop', s.name, 'slug', s.slug, 'at', t.finished_at)
  from tickets t join shops s on s.id = t.shop_id
  where t.customer_id = auth.uid() and session_alive() and t.status in ('done', 'paid') and t.finished_at > now() - interval '7 days'
    and not exists (select 1 from reviews r where r.ticket_id = t.id)
    and not exists (select 1 from reviews r where r.customer_id = t.customer_id and r.shop_id = t.shop_id and r.created_at > t.finished_at)
  order by t.finished_at desc limit 1
$function$;

CREATE OR REPLACE FUNCTION public.platform_me()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when platform_role(auth.uid()) is null or not session_alive() then null else jsonb_build_object(
    'role', platform_role(auth.uid()),
    'role_label', (select c.name from platform_roles r join platform_custom_roles c on c.id=r.custom_role_id where r.user_id=auth.uid()), 'perms', to_jsonb(platform_role_perms(platform_role(auth.uid()))),
    'aal', coalesce(jwt_claims() ->> 'aal', 'aal1'), 'mfa_enrolled', mfa_enrolled(auth.uid()),
    'mfa_required', admin_mfa_required(), 'aal_ok', platform_aal_ok(), 'recent_mfa', platform_recent_mfa()) end
$function$;

CREATE OR REPLACE FUNCTION public.settings_save(p_prefs jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare clean jsonb;
begin
  perform require_live_session();
  if auth.uid() is null then raise exception 'ادخل الأول.' using errcode = 'P0001'; end if;
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' then raise exception 'الإعدادات مش مظبوطة.' using errcode = 'P0001'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into clean
  from jsonb_each(p_prefs)
  where key in ('theme', 'style', 'lang', 'text', 'motion', 'sound', 'tone', 'vibrate', 'radius', 'start', 'notify', 'more', 'bar', 'desk');
  if clean ? 'notify' and jsonb_typeof(clean -> 'notify') <> 'object' then clean := clean - 'notify'; end if;
  if clean ? 'tone' and coalesce(clean ->> 'tone', '') not in ('bell', 'chime', 'beep') then clean := clean - 'tone'; end if;
  if clean ? 'more' and (jsonb_typeof(clean -> 'more') <> 'array' or jsonb_array_length(clean -> 'more') > 40
      or exists (select 1 from jsonb_array_elements(clean -> 'more') e
                 where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z_]{1,24}$')) then
    clean := clean - 'more';
  end if;
  if clean ? 'bar' and (jsonb_typeof(clean -> 'bar') <> 'array' or jsonb_array_length(clean -> 'bar') > 4
      or exists (select 1 from jsonb_array_elements(clean -> 'bar') e
                 where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z_]{1,24}$')) then
    clean := clean - 'bar';
  end if;
  if clean ? 'desk' and coalesce(clean ->> 'desk', '') not in ('auto', 'easy', 'full') then clean := clean - 'desk'; end if;
  if pg_column_size(clean) > 4096 then raise exception 'الإعدادات كبيرة قوي.' using errcode = 'P0001'; end if;
  insert into user_settings (user_id, prefs, updated_at) values (auth.uid(), clean, now())
  on conflict (user_id) do update set prefs = excluded.prefs, updated_at = now();
  return clean;
end $function$;

CREATE OR REPLACE FUNCTION public.shop_loyalty(p_shop uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when s.loyalty10 then jsonb_build_object('stamps', visits_at(s.id, me.id) % s.loyalty_every,
              'free_next', me.id is not null and visits_at(s.id, me.id) % s.loyalty_every = s.loyalty_every - 1,
              'every', s.loyalty_every, 'reward', s.loyalty_reward, 'value', s.loyalty_value) end
  from shops s, (select case when session_alive() then auth.uid() end as id) me where s.id = p_shop
$function$;
