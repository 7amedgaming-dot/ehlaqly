-- L05-10: the desk's queue and till calls check the caller's role, not only that they work in the shop (R26.1).
-- The desk already hides these from an accountant (and from a custom role without «queue» / «pos»), but the
-- functions below only asked require_staff, so a direct call went through. Each is its live version with one line
-- changed: «queue» for bookings and the chairs, «pos» for receipts and payments. shop_close_ticket takes either,
-- because pos_sell calls it for a till-only role. Owner, manager, cashier and barber have both: nothing changes for them.

-- live version: 20261115000000_init.sql
create or replace function staff_chair(p_chair uuid) returns chairs
language plpgsql security definer set search_path = public as $$
declare c chairs;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الكرسي مش موجود.' using errcode = 'P0001'; end if;
  perform require_shop_perm(c.shop_id, 'queue');
  -- a worker can only operate their own chair; the owner can operate all
  if exists (select 1 from chairs w where w.shop_id = c.shop_id and w.profile_id = auth.uid())
     and c.profile_id is distinct from auth.uid()
     and not exists (select 1 from shops where id = c.shop_id and owner_id = auth.uid())
     and not is_admin() then
    raise exception 'ده كرسي زميلك.' using errcode = 'P0001';
  end if;
  perform lock_shop(c.shop_id);
  select * into c from chairs where id = p_chair;
  return c;
end $$;

-- live version: 20261118000000_tiers.sql
create or replace function shop_respond(p_request uuid, p_accept boolean, p_reason text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare sid uuid; cust uuid; nos int[];
begin
  select shop_id, customer_id into sid, cust from tickets where group_id = p_request and status = 'requested' limit 1;
  if sid is null then
    if exists (select 1 from tickets where group_id = p_request) then return jsonb_build_object('status', 'done'); end if;
    raise exception 'الطلب ده مش موجود.' using errcode = 'P0001';
  end if;
  perform require_shop_perm(sid, 'queue');
  perform lock_shop(sid);
  if not p_accept then
    update tickets set status = 'rejected', responded_at = now(), reject_reason = nullif(left(trim(coalesce(p_reason, '')), 200), '')
      where group_id = p_request and status = 'requested';
    perform notify_user(cust, sid, 'warn', 'المحل مش هيقدر ياخد حجزك',
      coalesce('السبب: ' || nullif(trim(p_reason), ''), 'جرّب محل تاني قريب أو وقت تاني.'));
    return jsonb_build_object('status', 'rejected');
  end if;
  nos := accept_request(p_request);
  return jsonb_build_object('status', 'accepted', 'numbers', to_jsonb(nos));
end $$;

-- live version: 20261212000130_propose_new_time.sql
create or replace function shop_propose_time(p_request uuid, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sid uuid; cust uuid; dur int; s shops;
begin
  select shop_id, customer_id into sid, cust from tickets where group_id = p_request and status = 'requested' limit 1;
  if sid is null then raise exception 'الطلب ده اتقفل.' using errcode = 'P0001'; end if;
  perform require_shop_perm(sid, 'queue');
  perform lock_shop(sid);
  select coalesce(max(duration_min), 30) into dur from tickets where group_id = p_request and status = 'requested';
  if p_at is null or not exists (
       select 1 from jsonb_array_elements(shop_slots(sid, (p_at at time zone 'Africa/Cairo')::date, dur)) x
       where (x->>'at')::timestamptz = p_at) then
    raise exception 'الميعاد ده مش متاح. اختار ميعاد فاضي من المواعيد.' using errcode = 'P0001', hint = 'slot_full';
  end if;
  update tickets set proposed_at = p_at, requested_at = now() where group_id = p_request and status = 'requested';
  select * into s from shops where id = sid;
  perform notify_user(cust, sid, 'bell', 'المحل اقترح ميعاد تاني',
    format('%s اقترح يوم %s. وافق أو ارفض من صفحة الحجز.', s.name, to_char(p_at at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI')));
  return jsonb_build_object('status', 'proposed', 'at', p_at);
end $$;

-- live version: 20261212000314_service_bundles_options.sql
create or replace function shop_add_walk_in(p_shop uuid, p_services text[], p_pref_chair uuid default null, p_name text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare s shops; k text; dur int := 0; price int := 0; t tickets; no_ int;
begin
  perform require_shop_perm(p_shop, 'queue');
  s := lock_shop(p_shop);
  if p_services is null or cardinality(p_services) = 0 then raise exception 'اختار خدمة.' using errcode = 'P0001'; end if;
  foreach k in array p_services loop
    if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
    dur := dur + (select duration_min from service_catalog where key = k);
    price := price + svc_price_for(s, k, p_pref_chair);
  end loop;
  price := coalesce(bundle_price(p_shop, p_services), price);
  update shops set next_ticket_no = next_ticket_no + 1 where id = p_shop returning next_ticket_no - 1 into no_;
  insert into tickets (shop_id, no, name, source, services, duration_min, price, preferred_chair_id, queue_pos, checked_in)
  values (p_shop, no_, coalesce(nullif(trim(p_name), ''), 'زبون'), 'walk_in', p_services, dur, price, p_pref_chair,
          (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = p_shop), true)
  returning * into t;
  perform settle_shop(p_shop, now());
  return t.id;
end $$;

-- live version: 20261212000314_service_bundles_options.sql
create or replace function shop_desk_book(p_shop uuid, p_name text, p_phone text, p_services text[],
                                          p_at timestamptz default null, p_pref_chair uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s shops; k text; dur int := 0; price int := 0; t tickets; no_ int; slot timestamptz; slot_end timestamptz; cap int;
        nm text := nullif(trim(coalesce(p_name, '')), ''); ph text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
begin
  perform require_shop_perm(p_shop, 'queue');
  perform require_feature(p_shop, 'queue');
  s := lock_shop(p_shop);
  if nm is null then raise exception 'اكتب اسم الزبون.' using errcode = 'P0001'; end if;
  if length(nm) > 60 then raise exception 'الاسم طويل.' using errcode = 'P0001'; end if;
  if ph is not null and ph !~ '^(01[0125][0-9]{8}|\+[0-9]{8,15})$' then raise exception 'رقم الموبايل مش مظبوط.' using errcode = 'P0001'; end if;
  if p_services is null or cardinality(p_services) = 0 then raise exception 'اختار خدمة.' using errcode = 'P0001'; end if;
  foreach k in array p_services loop
    if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
    dur := dur + svc_minutes(p_shop, k);
    price := price + svc_price_for(s, k, p_pref_chair);
  end loop;
  price := coalesce(bundle_price(p_shop, p_services), price);
  if dur = 0 then dur := 30; end if;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الكرسي ده مش في المحل.' using errcode = 'P0001';
  end if;

  if p_at is null then
    update shops set next_ticket_no = next_ticket_no + 1 where id = p_shop returning next_ticket_no - 1 into no_;
    insert into tickets (shop_id, no, name, phone, source, services, duration_min, price, preferred_chair_id, queue_pos, checked_in, responded_at)
    values (p_shop, no_, nm, ph, 'walk_in', p_services, dur, price, p_pref_chair,
            (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = p_shop), false, now())
    returning * into t;
    perform settle_shop(p_shop, now());
  else
    slot := slot_of(p_at);
    if slot < now() then raise exception 'الميعاد ده فات.' using errcode = 'P0001'; end if;
    if slot > now() + interval '60 days' then raise exception 'الميعاد بعيد أوي.' using errcode = 'P0001'; end if;
    select greatest(count(*), 1)::int into cap from chairs where shop_id = p_shop;
    slot_end := slot + make_interval(mins => appt_minutes(dur));
    if appt_load(p_shop, slot, slot_end) >= cap then
      raise exception 'الميعاد ده اتملى. اختار ميعاد تاني.' using errcode = 'P0001', hint = 'slot_full';
    end if;
    if p_pref_chair is not null and exists (
      select 1 from tickets b where b.shop_id = p_shop and coalesce(b.chair_id, b.preferred_chair_id) = p_pref_chair
        and b.status in ('requested', 'booked', 'queued', 'called', 'serving')
        and b.scheduled_at < slot_end
        and b.scheduled_at + make_interval(mins => appt_minutes(b.duration_min)) > slot
    ) then
      raise exception 'الحلاق ده عنده حجز في الميعاد ده.' using errcode = 'P0001', hint = 'slot_full';
    end if;
    insert into tickets (shop_id, group_id, group_index, group_size, no, name, phone, source, services, duration_min, price,
                         preferred_chair_id, queue_pos, checked_in, status, requested_at, responded_at, scheduled_at)
    values (p_shop, gen_random_uuid(), 1, 1, null, nm, ph, 'walk_in', p_services, dur, price, p_pref_chair, null, false,
            'booked', now(), now(), slot)
    returning * into t;
  end if;
  return jsonb_build_object('id', t.id, 'no', t.no, 'status', t.status, 'scheduled_at', t.scheduled_at);
end $$;

-- live version: 20261212000260_desk_booking_retries.sql
create or replace function shop_desk_book_retryable(
  p_shop uuid, p_request_id text, p_name text, p_phone text, p_services text[],
  p_at timestamptz default null, p_pref_chair uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  who uuid := require_user(); prior desk_booking_requests; booked jsonb;
  payload bytea := sha256(convert_to(jsonb_build_array(btrim(p_name), regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'),
                                                       p_services, extract(epoch from p_at), p_pref_chair)::text, 'UTF8'));
begin
  perform require_shop_perm(p_shop, 'queue');
  perform require_feature(p_shop, 'queue');
  if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_-]{8,64}$' then
    raise exception 'رقم محاولة الحجز مش مظبوط.' using errcode = '22023';
  end if;
  perform lock_shop(p_shop);
  select * into prior from desk_booking_requests where shop_id = p_shop and actor = who and request_key = p_request_id;
  if found then
    if prior.payload_hash <> payload then
      raise exception 'الحجز ده اتقدم قبل كده ببيانات مختلفة.' using errcode = 'P0001', hint = 'request_changed';
    end if;
    return prior.result;
  end if;
  booked := shop_desk_book(p_shop, p_name, p_phone, p_services, p_at, p_pref_chair);
  insert into desk_booking_requests (shop_id, request_key, actor, payload_hash, result)
  values (p_shop, p_request_id, who, payload, booked);
  return booked;
end $$;

-- live version: 20261212000129_shop_customer_blocks.sql
create or replace function shop_unblock_customer(p_shop uuid, p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_shop_perm(p_shop, 'queue');
  delete from shop_customer_blocks where shop_id = p_shop and customer_id = p_customer;
end $$;

-- live version: 20261212000129_shop_customer_blocks.sql
create or replace function shop_block_request(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid; cust uuid;
begin
  select shop_id, customer_id into sid, cust from tickets where group_id = p_request and customer_id is not null limit 1;
  if sid is null then raise exception 'الطلب ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_shop_perm(sid, 'queue');
  insert into shop_customer_blocks (shop_id, customer_id, created_by) values (sid, cust, auth.uid()) on conflict do nothing;
  if exists (select 1 from tickets where group_id = p_request and status = 'requested') then
    perform shop_respond(p_request, false, '');
  end if;
end $$;

-- live version: 20261212000118_booking_ticket_turns.sql
create or replace function shop_call_simple(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  select * into t from tickets where id = p_ticket;
  if not found then raise exception 'الحجز مش موجود.' using errcode = 'P0001'; end if;
  perform require_shop_perm(t.shop_id, 'queue');
  perform lock_shop(t.shop_id);
  if shop_mode(t.shop_id) <> 'simple' then raise exception 'نادِ الزبون من شاشة الدور.' using errcode = 'P0001'; end if;
  update tickets set status = 'called', called_at = now()
    where id = p_ticket and status = 'queued' and group_id is not null and customer_id is not null;
  if found then perform refresh_shop_counts(t.shop_id); end if;
end $$;

-- live version: 20261212000245_booking_cancellation_reason.sql
create or replace function shop_queue_cancel(p_ticket uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; why text := nullif(left(trim(coalesce(p_reason, '')), 200), '');
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_shop_perm(t.shop_id, 'queue');
  if why is null then raise exception 'اكتب سبب الإلغاء.' using errcode = 'P0001'; end if;
  perform lock_shop(t.shop_id);
  select * into t from tickets where id = p_ticket;
  if t.status = 'cancelled' then return; end if;
  if t.status not in ('queued', 'called', 'booked') then
    raise exception 'مينفعش تلغي الحجز بعد بدء الخدمة.' using errcode = 'P0001';
  end if;
  update tickets set status = 'cancelled', chair_id = null, reject_reason = why, responded_at = coalesce(responded_at, now()) where id = t.id;
  update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null where ticket_id = t.id;
  if t.customer_id is not null then
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل لغى دورك', 'السبب: ' || why);
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

-- live version: 20261212000134_queue_move_chair.sql
create or replace function shop_queue_move(p_ticket uuid, p_chair uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null or t.status <> 'queued' then raise exception 'الزبون ده مش في الدور.' using errcode = 'P0001'; end if;
  perform require_shop_perm(t.shop_id, 'queue');
  if p_chair is not null and not exists (select 1 from chairs where id = p_chair and shop_id = t.shop_id) then
    raise exception 'الكرسي ده مش في محلك.' using errcode = 'P0001';
  end if;
  perform lock_shop(t.shop_id);
  update tickets set preferred_chair_id = p_chair where id = t.id;
  perform settle_shop(t.shop_id, now());
end $$;

-- live version: 20261212000250_queue_reorder.sql
create or replace function shop_queue_reorder(p_ticket uuid, p_before uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; b tickets; ids uuid[]; old_i int; new_i int; base bigint;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null or t.status <> 'queued' then raise exception 'الزبون ده مش في الدور.' using errcode = 'P0001'; end if;
  perform require_shop_perm(t.shop_id, 'queue');
  if p_before = p_ticket then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  perform lock_shop(t.shop_id);
  if p_before is not null then
    select * into b from tickets where id = p_before;
    if b.id is null or b.shop_id <> t.shop_id or b.status <> 'queued' then
      raise exception 'الزبون التاني مش في الدور.' using errcode = 'P0001';
    end if;
  end if;

  select array_agg(id order by queue_pos, id), min(queue_pos) into ids, base
    from tickets where shop_id = t.shop_id and status = 'queued';
  old_i := array_position(ids, t.id);
  ids := array_remove(ids, t.id);
  if p_before is null then ids := ids || t.id;
  else
    new_i := array_position(ids, p_before);
    ids := ids[1:new_i - 1] || t.id || ids[new_i:];
  end if;
  new_i := array_position(ids, t.id);

  update tickets k set queue_pos = base + o.i - 1
    from unnest(ids) with ordinality as o(id, i) where k.id = o.id and k.queue_pos is distinct from base + o.i - 1;

  if new_i > old_i and t.customer_id is not null then
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'دورك اتأخر', 'المحل غيّر ترتيب الدور. تابع وقتك من صفحة الحجز.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

-- live version: 20261212000133_queue_skip_cancel.sql
create or replace function shop_queue_skip(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; last_ int;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null or t.status <> 'queued' then raise exception 'الزبون ده مش في الدور.' using errcode = 'P0001'; end if;
  perform require_shop_perm(t.shop_id, 'queue');
  perform lock_shop(t.shop_id);
  select coalesce(max(queue_pos), 0) into last_ from tickets where shop_id = t.shop_id and status = 'queued';
  update tickets set queue_pos = last_ + 1 where id = t.id;
  if t.customer_id is not null then
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'دورك اتأخر', 'المحل رجّع دورك لآخر الدور. تابع وقتك من صفحة الحجز.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

-- live version: 20261115000000_init.sql
create or replace function shop_remove(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null then return; end if;
  perform require_shop_perm(t.shop_id, 'queue');
  perform lock_shop(t.shop_id);
  update tickets set status = 'cancelled' where id = t.id and status = 'queued';
  if found then perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل شالك من الدور', 'كلم المحل لو فيه حاجة غلط، أو احجز تاني.'); end if;
  perform settle_shop(t.shop_id, now());
end $$;

-- live version: 20261212000309_optional_customer_booking_services.sql
create or replace function shop_close_ticket(p_ticket uuid, p_outcome text) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; s shops; disc int := 0; reward boolean;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  if not shop_can(t.shop_id, 'queue') then perform require_shop_perm(t.shop_id, 'pos'); end if;
  if p_outcome not in ('done', 'no_show', 'cancel', 'checkout') then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  s := lock_shop(t.shop_id);
  select * into t from tickets where id = p_ticket;
  if p_outcome = 'cancel' then
    if t.status <> 'booked' then return; end if;
    raise exception 'حدّث الصفحة واكتب سبب الإلغاء.' using errcode = 'P0001';
  end if;
  if t.status not in ('queued', 'called', 'serving') then return; end if;
  update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null where ticket_id = t.id;
  if p_outcome in ('done', 'checkout') then
    if p_outcome = 'checkout' then perform require_feature(t.shop_id, 'pos'); end if;
    reward := loyalty_free_next(t.shop_id, t.customer_id);
    if reward and cardinality(t.services) > 0 then
      disc := least(t.price, loyalty_gift(t.shop_id, least(t.price, coalesce(svc_price(s, t.services[1]), 0))));
    end if;
    if p_outcome = 'checkout' or t.checkout_managed then
      update tickets set status = 'done', finished_at = now(), loyalty_reward = reward, pay_discount = disc,
        checkout_managed = true, pay_method = null, paid_total = null, chair_id = null where id = t.id;
    else
      update tickets set status = 'paid', finished_at = now(), loyalty_reward = reward, pay_method = 'cash',
        pay_discount = disc, paid_total = t.price - disc, chair_id = null where id = t.id;
    end if;
    perform notify_user(t.customer_id, t.shop_id, 'ok', 'نعيمًا!',
      case when disc > 0 then 'الزيارة دي عليها هدية كارت الولاء. قيّم المحل من الأبليكيشن.' else 'خلصت الحلاقة. قيّم المحل من الأبليكيشن.' end);
  else
    update tickets set status = 'no_show', chair_id = null where id = t.id;
    update profiles set no_shows = no_shows + 1 where id = t.customer_id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل سجلك غياب', 'الحجز اتلغى عشان مجتش.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

-- live version: 20261121000000_shop_tools.sql
create or replace function shop_receipt_create(p_shop uuid, p_items jsonb, p_source text, p_name text default '',
                                               p_phone text default null, p_discount int default 0, p_pay text default 'cash',
                                               p_barber text default '', p_note text default '', p_ticket uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; it jsonb; clean jsonb := '[]'::jsonb; nm text; pr int; sub int := 0; no_ int; ph text; r receipts;
begin
  perform require_shop_perm(p_shop, 'pos');
  select * into s from shops where id = p_shop for update;
  if p_source not in ('street', 'regular', 'app', 'phone', 'home') then raise exception 'اختار الزبون جه منين.' using errcode = 'P0001'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'اختار الشغل اللي اتعمل.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > 20 then raise exception 'الفاتورة فيها حاجات كتير.' using errcode = 'P0001'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    nm := nullif(trim(coalesce(it->>'name', '')), '');
    if it ? 'key' and (it->>'key') is not null then
      if not exists (select 1 from service_catalog where key = it->>'key') then raise exception 'خدمة مش معروفة.' using errcode = 'P0001'; end if;
      nm := coalesce(nm, (select name from service_catalog where key = it->>'key'));
      pr := coalesce((it->>'price')::int, svc_price(s, it->>'key'));
    else
      if nm is null then raise exception 'اكتب اسم الشغل.' using errcode = 'P0001'; end if;
      pr := (it->>'price')::int;
    end if;
    if pr is null or pr < 0 or pr > 100000 then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
    clean := clean || jsonb_build_array(jsonb_build_object('key', it->>'key', 'name', left(nm, 40), 'price', pr));
    sub := sub + pr;
  end loop;
  if coalesce(p_discount, 0) < 0 or coalesce(p_discount, 0) > sub then raise exception 'الخصم أكبر من الحساب.' using errcode = 'P0001'; end if;
  if coalesce(p_pay, 'cash') not in ('cash', 'vodafone_cash', 'instapay', 'card') then raise exception 'طريقة دفع مش مظبوطة.' using errcode = 'P0001'; end if;
  ph := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  if ph is not null and ph !~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$' then
    raise exception 'رقم الموبايل مش مظبوط (اكتبه 11 رقم أو سيبه فاضي).' using errcode = 'P0001';
  end if;
  if p_ticket is not null and not exists (select 1 from tickets where id = p_ticket and shop_id = p_shop) then
    raise exception 'الحجز ده مش في محلك.' using errcode = 'P0001';
  end if;
  if p_ticket is not null and exists (select 1 from receipts where ticket_id = p_ticket) then
    raise exception 'الحجز ده اتعمله فاتورة قبل كده.' using errcode = 'P0001';
  end if;
  update shops set next_receipt_no = next_receipt_no + 1 where id = p_shop returning next_receipt_no - 1 into no_;
  insert into receipts (shop_id, no, ticket_id, barber, customer_name, customer_phone, source, items, discount, total, pay_method, note, created_by)
  values (p_shop, no_, p_ticket, left(trim(coalesce(p_barber, '')), 60), left(trim(coalesce(p_name, '')), 60), ph, p_source, clean,
          coalesce(p_discount, 0), sub - coalesce(p_discount, 0), coalesce(p_pay, 'cash'), left(trim(coalesce(p_note, '')), 200), auth.uid())
  returning * into r;
  return to_jsonb(r) || jsonb_build_object('shop_name', s.name, 'shop_area', s.area);
end $$;

-- live version: 20261116000000_billing.sql
create or replace function shop_confirm_payment(p_ticket uuid, p_method text, p_amount int) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  select * into t from tickets where id = p_ticket for update;
  if t.id is null then raise exception 'العملية دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_shop_perm(t.shop_id, 'pos');
  if t.pay_confirmed then return; end if;
  if t.status not in ('done', 'paid') then raise exception 'الحلاقة لسه ما خلصتش.' using errcode = 'P0001'; end if;
  if p_method not in ('cash', 'vodafone_cash', 'instapay', 'card') then raise exception 'اختار طريقة الدفع.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount not between 0 and 100000 then raise exception 'اكتب المبلغ صح.' using errcode = 'P0001'; end if;
  update tickets set status = 'paid', pay_method = p_method, pay_received = p_amount, pay_confirmed = true,
                     paid_total = coalesce(paid_total, p_amount), pay_confirmed_at = now(), pay_confirmed_by = auth.uid()
    where id = t.id;
end $$;
