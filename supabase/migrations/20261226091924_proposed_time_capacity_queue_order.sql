-- fix: a proposed time could double-book a slot, and a later appointment went ahead of an earlier one (B-17, B-18, B-19)
--
-- 1. «اقترح ميعاد تاني»: neither the proposal nor the customer's yes looked at who is already booked. A full slot, or one
--    taken while the customer was deciding, ended with two bookings for one chair (R10.5: no overlap).
-- 2. An appointment joining the queue was put before everybody waiting. The rule is ahead of walk-ins; earlier
--    appointments that still wait keep their place before it.
-- 3. A request that expired or was cancelled in the same moment could still be answered: the plan lost a booking and the
--    customer got two opposite messages. The shop row is now locked first and the request read again.

/** May this request take this time? Same answer as the customer's calendar, without its lead time (the caller checks it). */
create or replace function request_fits(p_request uuid, p_shop uuid, p_at timestamptz) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare mins int[]; workers uuid[]; state text;
begin
  -- one barber asked for by several people of a group serves one of them; the others take any chair
  select array_agg(x.duration_min order by x.group_index), array_agg(case when x.nth = 1 then x.preferred_chair_id end order by x.group_index)
    into mins, workers
  from (select duration_min, group_index, preferred_chair_id, row_number() over (partition by preferred_chair_id order by group_index) nth
        from tickets where group_id = p_request and status = 'requested') x;
  if mins is null then return false; end if;
  state := customer_slot_state(p_shop, p_at, mins, workers, p_request);
  if state = 'unavailable' and p_at < now() + make_interval(mins => (select book_lead_min from shops where id = p_shop)) then
    -- closer than the shop's booking lead: only the chairs count
    return appt_load(p_shop, p_at, p_at + make_interval(mins => (select max(appt_minutes(m)) from unnest(mins) m)), p_request) + cardinality(mins)
      <= greatest((select count(*) from chairs where shop_id = p_shop and status <> 'off'), 1);
  end if;
  return state = 'available';
end $$;
revoke all on function request_fits(uuid, uuid, timestamptz) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function request_fits(uuid, uuid, timestamptz) from anon, authenticated; end if;
end $$;

create or replace function shop_propose_time(p_request uuid, p_at timestamp with time zone) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare sid uuid; cust uuid; dur int; s shops;
begin
  select shop_id, customer_id into sid, cust from tickets where group_id = p_request and status = 'requested' limit 1;
  if sid is null then raise exception 'الطلب ده اتقفل.' using errcode = 'P0001'; end if;
  perform require_shop_perm(sid, 'queue');
  perform lock_shop(sid);
  select coalesce(max(duration_min), 30) into dur from tickets where group_id = p_request and status = 'requested';
  if p_at is null or not exists (
       select 1 from jsonb_array_elements(shop_slots(sid, (p_at at time zone 'Africa/Cairo')::date, dur)) x
       where (x->>'at')::timestamptz = p_at) or not request_fits(p_request, sid, p_at) then
    raise exception 'الميعاد ده مش متاح. اختار ميعاد فاضي من المواعيد.' using errcode = 'P0001', hint = 'slot_full';
  end if;
  update tickets set proposed_at = p_at, requested_at = now() where group_id = p_request and status = 'requested';
  select * into s from shops where id = sid;
  perform notify_user(cust, sid, 'bell', 'المحل اقترح ميعاد تاني',
    format('%s اقترح يوم %s. وافق أو ارفض من صفحة الحجز.', s.name, to_char(p_at at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI')));
  return jsonb_build_object('status', 'proposed', 'at', p_at);
end $$;

create or replace function customer_answer_proposal(p_request uuid, p_accept boolean) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare u uuid := require_user(); sid uuid; at_ timestamptz; nos int[]; owner uuid;
begin
  select shop_id, proposed_at into sid, at_ from tickets
    where group_id = p_request and status = 'requested' and customer_id = u and proposed_at is not null limit 1;
  if sid is null then raise exception 'مفيش ميعاد مقترح على الطلب ده.' using errcode = 'P0001'; end if;
  perform lock_shop(sid);
  select owner_id into owner from shops where id = sid;
  if not coalesce(p_accept, false) then
    update tickets set status = 'cancelled', proposed_at = null, responded_at = now() where group_id = p_request and status = 'requested';
    perform notify_user(owner, sid, 'info', 'الزبون مش مناسبه الميعاد', 'اتلغى الطلب.');
    return jsonb_build_object('status', 'cancelled');
  end if;
  -- the shop is locked now: the request may have expired, and the time may have gone to somebody else
  if not exists (select 1 from tickets where group_id = p_request and status = 'requested' and proposed_at = at_) then
    raise exception 'مفيش ميعاد مقترح على الطلب ده.' using errcode = 'P0001';
  end if;
  if at_ < now() + interval '15 minutes' then raise exception 'الميعاد ده فات. احجز من جديد.' using errcode = 'P0001'; end if;
  if not request_fits(p_request, sid, at_) then
    raise exception 'الميعاد ده اتملى. استنى المحل يقترح ميعاد تاني، أو الغي الطلب واحجز من جديد.' using errcode = 'P0001', hint = 'slot_full';
  end if;
  update tickets set scheduled_at = at_, proposed_at = null where group_id = p_request and status = 'requested';
  nos := accept_request(p_request);
  perform notify_user(owner, sid, 'ok', 'الزبون وافق على الميعاد',
    format('الميعاد يوم %s اتأكد.', to_char(at_ at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI')));
  return jsonb_build_object('status', 'accepted', 'numbers', to_jsonb(nos));
end $$;

create or replace function shop_respond(p_request uuid, p_accept boolean, p_reason text DEFAULT ''::text) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare sid uuid; cust uuid; nos int[];
begin
  select shop_id, customer_id into sid, cust from tickets where group_id = p_request and status = 'requested' limit 1;
  if sid is null then
    if exists (select 1 from tickets where group_id = p_request) then return jsonb_build_object('status', 'done'); end if;
    raise exception 'الطلب ده مش موجود.' using errcode = 'P0001';
  end if;
  perform require_shop_perm(sid, 'queue');
  perform lock_shop(sid);
  if not exists (select 1 from tickets where group_id = p_request and status = 'requested') then
    return jsonb_build_object('status', 'done');   -- expired, cancelled or answered while we waited for the lock
  end if;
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

create or replace function requests_tick() returns integer
language plpgsql
security definer
set search_path = public
as $$
declare r record; n int := 0; t record; no_ int; front bigint; prev bigint; nos int[];
begin
  for r in
    select group_id, min(customer_id::text)::uuid as cust, min(shop_id::text)::uuid as sid from tickets
    where status = 'requested'
      and ((proposed_at is null and scheduled_at is null and requested_at < now() - interval '10 minutes')
        or (proposed_at is null and scheduled_at is not null and (requested_at < now() - interval '10 minutes' or scheduled_at < now() + interval '15 minutes'))
        -- a time the shop proposed waits 30 minutes for the customer, and never past 15 minutes before it
        or (proposed_at is not null and (requested_at < now() - interval '30 minutes' or proposed_at < now() + interval '15 minutes')))
    group by group_id order by 3
  loop
    perform 1 from shops where id = r.sid for update;   -- an answer in the same moment finishes first
    update tickets set status = 'expired', responded_at = now() where group_id = r.group_id and status = 'requested';
    -- accepted (or cancelled) in the same moment: nothing expired, so no «ما ردش»
    if found then
      -- opens the request itself, which has «شوف حلاقين تانيين قريبين»
      insert into notifications (user_id, shop_id, kind, title, body, url)
      select r.cust, r.sid, 'warn', 'المحل ما ردش على طلبك', 'جرّب تحجز في محل تاني قريب، أو اتصل بالمحل.', '/r/' || r.group_id
      where r.cust is not null;
      n := n + 1;
    end if;
  end loop;

  -- halfway through the 10 minutes: one reminder to the owner. What expired above is no longer 'requested'.
  for r in
    update tickets set reminded_at = now()
    where status = 'requested' and proposed_at is null and reminded_at is null and requested_at < now() - interval '5 minutes'
    returning group_id, shop_id, group_index
  loop
    if r.group_index = (select min(group_index) from tickets where group_id = r.group_id) then
      perform notify_user((select owner_id from shops where id = r.shop_id), r.shop_id, 'bell', 'طلب حجز مستني ردك',
        'فيه زبون مستني من 5 دقايق. اقبل أو ارفض من «الطلبات» قبل ما الطلب يتلغي لوحده.');
      n := n + 1;
    end if;
  end loop;

  for r in
    select group_id, min(customer_id::text)::uuid as cust, min(shop_id::text)::uuid as sid, min(scheduled_at) as at from tickets
    where status = 'booked' and scheduled_at <= now() + interval '15 minutes' group by group_id order by 3, 4, 1
  loop
    perform lock_shop(r.sid);
    select coalesce(min(queue_pos), 1) into front from tickets where shop_id = r.sid and status = 'queued';
    -- after the earlier appointments that still wait before the first walk-in
    select max(queue_pos) into prev from tickets where shop_id = r.sid and status = 'queued' and scheduled_at <= r.at
      and queue_pos < coalesce((select min(queue_pos) from tickets where shop_id = r.sid and status = 'queued' and scheduled_at is null), 9223372036854775807);
    if prev is not null then
      update tickets set queue_pos = queue_pos + 100 where shop_id = r.sid and status = 'queued' and queue_pos > prev;
    end if;
    nos := '{}';
    for t in select id, group_index from tickets where group_id = r.group_id and status = 'booked' order by group_index loop
      update shops set next_ticket_no = next_ticket_no + 1 where id = r.sid returning next_ticket_no - 1 into no_;
      -- appointments go ahead of walk-ins who are still waiting
      update tickets set status = 'queued', no = no_, queue_pos = coalesce(prev, front - 100) + t.group_index where id = t.id;
      nos := nos || no_;
    end loop;
    if not exists (select 1 from booking_reminders where group_id = r.group_id and audience = 'customer'
                   and status in ('scheduled', 'sent') and offset_min <= 20) then
      perform notify_user(r.cust, r.sid, 'bell', 'ميعادك قرّب',
        format('رقمك %s. اتحرك على المحل دلوقتي.', array_to_string(array(select '#' || x from unnest(nos) x), ' و')));
    end if;
    perform settle_shop(r.sid, now());
    n := n + 1;
  end loop;
  return n;
end $$;
