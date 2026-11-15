-- 1. A booking is a request until the barber accepts it from the shop's account.
--    Before acceptance: no ticket number, no place in the queue, no wait time, nothing counted on the plan.
--    On acceptance: the whole group gets numbers and places at once (or none, if the plan is full).
--    Rejected or unanswered (10 minutes) requests close with a clear message to the customer.
-- 2. Customers only find shops that are verified AND on a trial or a valid subscription.
-- 3. Each shop can be linked to its own Google place (photos, rating, address come from Google at view time;
--    membership, services, prices, queue and booking come from احلقلي).

-- ============================================================ tickets: request states
alter table tickets drop constraint if exists tickets_status_check;
alter table tickets add constraint tickets_status_check
  check (status in ('requested', 'rejected', 'expired', 'queued', 'called', 'serving', 'done', 'paid', 'cancelled', 'no_show'));
alter table tickets alter column no drop not null;
alter table tickets alter column queue_pos drop not null;
alter table tickets add column if not exists requested_at timestamptz;
alter table tickets add column if not exists responded_at timestamptz;
alter table tickets add column if not exists reject_reason text check (reject_reason is null or length(reject_reason) <= 200);
create index if not exists tickets_requested on tickets (shop_id, requested_at) where status = 'requested';

-- ============================================================ Google place link
alter table shops add column if not exists google_place_id text unique check (google_place_id is null or google_place_id ~ '^[A-Za-z0-9_-]{10,300}$');

/** Owner or admin links the shop to its Google place (picked from a search on the server). */
create or replace function shop_set_place(p_shop uuid, p_place_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  update shops set google_place_id = nullif(trim(p_place_id), '') where id = p_shop;
end $$;

/** Can customers book this shop right now? Verified, and on a trial or a valid subscription. */
create or replace function shop_bookable(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shops where id = p_shop and is_verified) and sub_state(p_shop) in ('trial', 'active', 'grace')
$$;

-- ============================================================ customers find only subscribed shops
drop function if exists nearby_shops(double precision, double precision, double precision);
create or replace function nearby_shops(p_lat double precision, p_lng double precision, p_radius_km double precision default 5)
returns table (id uuid, slug text, name text, area text, lat double precision, lng double precision, distance_km double precision,
               rating_avg numeric, rating_count int, is_open boolean, queue_len int, free_chairs int, chairs int,
               photo text, offer text, hours text, min_price int, google_place_id text)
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
    s.google_place_id
  from shops s, box
  where s.is_verified
    and sub_state(s.id) in ('trial', 'active', 'grace')
    and s.lat between p_lat - box.dlat and p_lat + box.dlat
    and s.lng between p_lng - box.dlng and p_lng + box.dlng
  order by distance_km
  limit 100;
$$;

/** One shop for its page: details, services with each shop's price and time, chairs and queue size. */
create or replace function shop_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'hours', s.hours, 'offer', s.offer,
    'photos', to_jsonb(s.photos), 'rating_avg', s.rating_avg, 'rating_count', s.rating_count, 'is_open', s.is_open,
    'grace_minutes', s.grace_minutes, 'loyalty10', s.loyalty10, 'google_place_id', s.google_place_id,
    'bookable', shop_bookable(s.id),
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

-- ============================================================ booking = request (replaces the billing version)
drop function if exists book(uuid, jsonb, uuid, text, int, text);
create or replace function book(p_shop uuid, p_members jsonb, p_pref_chair uuid default null,
                                p_mode text default 'walk', p_travel_min int default 10, p_request_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u uuid := require_user(); p profiles; s shops; grp uuid := gen_random_uuid();
  m jsonb; k text; keys text[]; dur int; price int; n int; i int := 0; t tickets; out_ids uuid[] := '{}';
  prev jsonb; res jsonb;
begin
  select * into p from profiles where id = u for update;     -- one booking at a time per customer
  if p.id is null then raise exception 'لازم تسجل دخول الأول.' using errcode = 'P0001'; end if;
  if coalesce(p.phone, '') = '' or length(trim(p.full_name)) < 2 then
    raise exception 'اكتب اسمك ورقم موبايلك الأول.' using errcode = 'P0001';
  end if;
  if p_request_id is not null then
    select result into prev from booking_requests where request_id = p_request_id and customer_id = u;
    if prev is not null then return prev; end if;
  end if;
  if exists (select 1 from tickets where customer_id = u and status in ('requested', 'queued', 'called', 'serving', 'done')) then
    raise exception 'عندك حجز شغال بالفعل.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) not between 1 and 5 then
    raise exception 'عدد الأفراد من 1 لـ 5.' using errcode = 'P0001';
  end if;
  if p_mode not in ('walk', 'car') then raise exception 'طريقة المجي مش مظبوطة.' using errcode = 'P0001'; end if;
  s := lock_shop(p_shop);
  if not shop_bookable(p_shop) then raise exception 'المحل ده مش بياخد حجوزات من احلقلي دلوقتي.' using errcode = 'P0001'; end if;
  if not s.is_open then raise exception 'المحل مقفول دلوقتي.' using errcode = 'P0001'; end if;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
  end if;
  n := jsonb_array_length(p_members);
  for m in select value from jsonb_array_elements(p_members) loop
    i := i + 1;
    if jsonb_typeof(m) <> 'array' or jsonb_array_length(m) = 0 then raise exception 'اختار خدمة لكل فرد.' using errcode = 'P0001'; end if;
    select array_agg(distinct x) into keys from jsonb_array_elements_text(m) x;
    dur := 0; price := 0;
    foreach k in array keys loop
      if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
      dur := dur + (select duration_min from service_catalog where key = k);
      price := price + svc_price(s, k);
    end loop;
    insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, phone, source, services,
                         duration_min, price, preferred_chair_id, queue_pos, travel_mode, travel_min, checked_in, status, requested_at)
    values (p_shop, u, grp, i, n, null,
            case when n > 1 then p.full_name || ' · فرد ' || i else p.full_name end, p.phone, 'app', keys,
            dur, price, p_pref_chair, null, p_mode, greatest(0, least(240, p_travel_min)), false, 'requested', now())
    returning * into t;
    out_ids := out_ids || t.id;
  end loop;
  perform notify_user(s.owner_id, p_shop, 'bell', 'طلب حجز جديد',
    format('%s عايز يحجز%s. اقبل أو ارفض من «الطلبات».', p.full_name, case when n > 1 then format(' لـ %s أفراد', n) else '' end));
  perform notify_user(u, p_shop, 'info', 'طلبك اتبعت للمحل', 'الطلب قيد التأكيد لحد ما الحلاق يرد. هنبلغك أول ما يرد.');
  res := jsonb_build_object('request_id', grp, 'ticket_ids', to_jsonb(out_ids), 'status', 'requested');
  if p_request_id is not null then
    insert into booking_requests (request_id, customer_id, result) values (p_request_id, u, res);
  end if;
  return res;
end $$;

/**
 * The barber accepts or rejects a whole request (one person or a group). On acceptance the group gets
 * ticket numbers and queue places together and counts on the plan; if the plan is full nothing is issued.
 * Answering twice does nothing the second time.
 */
create or replace function shop_respond(p_request uuid, p_accept boolean, p_reason text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare sid uuid; cust uuid; n int; t record; no_ int; full_msg text; s shops; nos int[] := '{}';
begin
  select shop_id, customer_id, count(*) over () into sid, cust, n from tickets
    where group_id = p_request and status = 'requested' limit 1;
  if sid is null then
    if exists (select 1 from tickets where group_id = p_request) then return jsonb_build_object('status', 'done'); end if;
    raise exception 'الطلب ده مش موجود.' using errcode = 'P0001';
  end if;
  perform require_staff(sid);
  s := lock_shop(sid);
  select count(*) into n from tickets where group_id = p_request and status = 'requested';
  if not p_accept then
    update tickets set status = 'rejected', responded_at = now(), reject_reason = nullif(left(trim(coalesce(p_reason, '')), 200), '')
      where group_id = p_request and status = 'requested';
    perform notify_user(cust, sid, 'warn', 'المحل مش هيقدر ياخد حجزك',
      coalesce('السبب: ' || nullif(trim(p_reason), ''), 'جرّب محل تاني قريب أو وقت تاني.'));
    return jsonb_build_object('status', 'rejected');
  end if;
  full_msg := take_tickets(sid, n);
  if full_msg is not null then raise exception '%', full_msg using errcode = 'P0001'; end if;
  for t in select id from tickets where group_id = p_request and status = 'requested' order by group_index loop
    update shops set next_ticket_no = next_ticket_no + 1 where id = sid returning next_ticket_no - 1 into no_;
    update tickets set status = 'queued', no = no_, responded_at = now(),
                       queue_pos = (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = sid)
      where id = t.id;
    nos := nos || no_;
  end loop;
  update tickets tk set initial_wait_min = greatest(1, ceil(e.start_min))::int
    from shop_estimate(sid) e where e.ticket_id = tk.id and tk.group_id = p_request;
  perform notify_user(cust, sid, 'ok', 'المحل قبل حجزك',
    format('رقمك %s في %s. هنقولك تتحرك امتى.', array_to_string(array(select '#' || x from unnest(nos) x), ' و'), s.name));
  perform settle_shop(sid, now());
  return jsonb_build_object('status', 'accepted', 'numbers', to_jsonb(nos));
end $$;

/** The shop's open requests, oldest first, grouped per request. */
create or replace function shop_requests(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(r order by r->>'requested_at') from (
      select jsonb_build_object('request_id', t.group_id, 'name', min(p.full_name), 'phone', min(p.phone), 'people', count(*),
                                'requested_at', min(t.requested_at), 'price', sum(t.price), 'duration_min', sum(t.duration_min),
                                'members', jsonb_agg(jsonb_build_object('services', to_jsonb(t.services), 'price', t.price) order by t.group_index)) as r
      from tickets t left join profiles p on p.id = t.customer_id
      where t.shop_id = p_shop and t.status = 'requested'
      group by t.group_id) x), '[]'::jsonb);
end $$;

/** Customer withdraws a request, or cancels a ticket (replaces the init version). */
create or replace function cancel(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets := my_ticket_locked(p_ticket);
begin
  if t.status = 'requested' then
    update tickets set status = 'cancelled', responded_at = now() where group_id = t.group_id and status = 'requested';
    return;
  end if;
  if t.status not in ('queued', 'called') then return; end if;
  update chairs set status = 'free', ticket_id = null, grace_until = null where ticket_id = t.id;
  update tickets set status = 'cancelled', chair_id = null where id = t.id;
  perform settle_shop(t.shop_id, now());
end $$;

/** Every minute: requests the shop did not answer in 10 minutes close, and the customer is told. */
create or replace function requests_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    select group_id, min(customer_id::text)::uuid as cust, min(shop_id::text)::uuid as sid from tickets
    where status = 'requested' and requested_at < now() - interval '10 minutes' group by group_id
  loop
    update tickets set status = 'expired', responded_at = now() where group_id = r.group_id and status = 'requested';
    perform notify_user(r.cust, r.sid, 'warn', 'المحل ما ردش على طلبك', 'جرّب تحجز في محل تاني قريب، أو اتصل بالمحل.');
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
declare f text;
begin
  foreach f in array array['requests_tick()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$
      select cron.schedule('ehlaqly-requests', '* * * * *', 'select public.requests_tick()')
      where not exists (select 1 from cron.job where jobname = 'ehlaqly-requests')
    $q$;
  end if;
end $$;
