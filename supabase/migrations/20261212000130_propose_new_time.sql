-- The shop proposes another time for a booking request; the customer must agree (owner's master plan R10.9:
-- «اقتراح موعد جديد يحتاج موافقة العميل»).
--   * shop_propose_time(request, at): staff, on an open request; the time must be a free slot of the shop
--     (shop_slots). The request stays «requested» with tickets.proposed_at set, and its clock restarts.
--   * customer_answer_proposal(request, accept): the customer who made it. Yes = the proposed time becomes the
--     booking's time and it is accepted at once (the shop already agreed: accept_request, counted on the plan).
--     No = the request is cancelled and the shop is told.
--   * requests_tick: an open proposal waits 30 minutes for the customer (and never past 15 minutes before the
--     proposed time); other requests keep the 10-minute rule.

alter table tickets add column if not exists proposed_at timestamptz;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant select (proposed_at) on tickets to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then grant select (proposed_at) on tickets to anon; end if;
end $$;

/** Staff: offer the customer another time for an open request. */
create or replace function shop_propose_time(p_request uuid, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sid uuid; cust uuid; dur int; s shops;
begin
  select shop_id, customer_id into sid, cust from tickets where group_id = p_request and status = 'requested' limit 1;
  if sid is null then raise exception 'الطلب ده اتقفل.' using errcode = 'P0001'; end if;
  perform require_staff(sid);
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

/** The customer: take the proposed time (booked at once) or say no (the request is cancelled). */
create or replace function customer_answer_proposal(p_request uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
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
  if at_ < now() + interval '15 minutes' then raise exception 'الميعاد ده فات. احجز من جديد.' using errcode = 'P0001'; end if;
  update tickets set scheduled_at = at_, proposed_at = null where group_id = p_request and status = 'requested';
  nos := accept_request(p_request);
  perform notify_user(owner, sid, 'ok', 'الزبون وافق على الميعاد',
    format('الميعاد يوم %s اتأكد.', to_char(at_ at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI')));
  return jsonb_build_object('status', 'accepted', 'numbers', to_jsonb(nos));
end $$;

-- live version: 20261212000125_reply_limit_10_minutes; an open proposal has its own wait
create or replace function requests_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; t record; no_ int; front int; nos int[];
begin
  for r in
    select group_id, min(customer_id::text)::uuid as cust, min(shop_id::text)::uuid as sid from tickets
    where status = 'requested'
      and ((proposed_at is null and scheduled_at is null and requested_at < now() - interval '10 minutes')
        or (proposed_at is null and scheduled_at is not null and (requested_at < now() - interval '10 minutes' or scheduled_at < now() + interval '15 minutes'))
        -- a time the shop proposed waits 30 minutes for the customer, and never past 15 minutes before it
        or (proposed_at is not null and (requested_at < now() - interval '30 minutes' or proposed_at < now() + interval '15 minutes')))
    group by group_id
  loop
    update tickets set status = 'expired', responded_at = now() where group_id = r.group_id and status = 'requested';
    perform notify_user(r.cust, r.sid, 'warn', 'المحل ما ردش على طلبك', 'جرّب تحجز في محل تاني قريب، أو اتصل بالمحل.');
    n := n + 1;
  end loop;

  for r in
    select group_id, min(customer_id::text)::uuid as cust, min(shop_id::text)::uuid as sid from tickets
    where status = 'booked' and scheduled_at <= now() + interval '15 minutes' group by group_id
  loop
    perform lock_shop(r.sid);
    select coalesce(min(queue_pos), 1) into front from tickets where shop_id = r.sid and status = 'queued';
    nos := '{}';
    for t in select id, group_index from tickets where group_id = r.group_id and status = 'booked' order by group_index loop
      update shops set next_ticket_no = next_ticket_no + 1 where id = r.sid returning next_ticket_no - 1 into no_;
      -- appointments go ahead of walk-ins who are still waiting
      update tickets set status = 'queued', no = no_, queue_pos = front - 100 + t.group_index where id = t.id;
      nos := nos || no_;
    end loop;
    perform notify_user(r.cust, r.sid, 'bell', 'ميعادك قرّب',
      format('رقمك %s. اتحرك على المحل دلوقتي.', array_to_string(array(select '#' || x from unnest(nos) x), ' و')));
    perform settle_shop(r.sid, now());
    n := n + 1;
  end loop;
  return n;
end $$;

-- live version: 20261212000117_booking_calls_chat; adds the proposed time
create or replace function shop_requests(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(r order by r->>'requested_at') from (
      select jsonb_build_object('request_id', t.group_id, 'name', min(p.full_name), 'people', count(*),
                                'requested_at', min(t.requested_at), 'scheduled_at', min(t.scheduled_at), 'proposed_at', min(t.proposed_at),
                                'price', sum(t.price), 'duration_min', sum(t.duration_min),
                                'no_shows', coalesce(max(p.no_shows), 0),
                                'visits', visits_at(p_shop, (array_agg(t.customer_id))[1]),
                                'free_visit', loyalty_free_next(p_shop, (array_agg(t.customer_id))[1]),
                                'members', jsonb_agg(jsonb_build_object('services', to_jsonb(t.services), 'price', t.price,
                                                                        'style', t.style, 'note', t.style_note) order by t.group_index)) as r
      from tickets t left join profiles p on p.id = t.customer_id
      where t.shop_id = p_shop and t.status = 'requested'
      group by t.group_id) x), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  revoke all on function requests_tick() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function requests_tick() from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function requests_tick() from authenticated; end if;
  foreach f in array array['shop_propose_time(uuid,timestamptz)', 'customer_answer_proposal(uuid,boolean)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
