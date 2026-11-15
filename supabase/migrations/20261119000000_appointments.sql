-- احلقلي: book for a chosen day and time («ميعاد»), not only «دلوقتي».
--  * The customer picks a 30-minute slot (from 30 minutes ahead, up to 14 days). A slot holds as many
--    people as the shop has chairs; a full slot can't be picked.
--  * It is still a request: the barber accepts or rejects (or it's auto-accepted). Accepted → 'booked':
--    confirmed day and time, counted on the plan, no queue number yet.
--  * 15 minutes before the time, the booking joins the front of the live queue and gets its number,
--    and the customer is told to come.
--  * The barber has up to an hour to answer a future request (but not past 15 minutes before its time).

alter table tickets drop constraint if exists tickets_status_check;
alter table tickets add constraint tickets_status_check
  check (status in ('requested', 'rejected', 'expired', 'booked', 'queued', 'called', 'serving', 'done', 'paid', 'cancelled', 'no_show'));
alter table tickets add column if not exists scheduled_at timestamptz;
create index if not exists tickets_booked on tickets (scheduled_at) where status = 'booked';

/** Slot start for a time: rounded down to the half hour. */
create or replace function slot_of(p_at timestamptz) returns timestamptz language sql immutable as $$
  select date_trunc('hour', p_at) + case when extract(minute from p_at) >= 30 then interval '30 minutes' else interval '0' end
$$;

/** People already holding a slot (requested or booked) at a shop. */
create or replace function slot_taken(p_shop uuid, p_slot timestamptz) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from tickets
  where shop_id = p_shop and status in ('requested', 'booked') and scheduled_at is not null and slot_of(scheduled_at) = p_slot
$$;

/** Free places per half-hour on one day (Cairo), 9 AM to midnight, for the booking screen. */
create or replace function shop_slots(p_shop uuid, p_day date) returns jsonb
language sql stable security definer set search_path = public as $$
  with cap as (select greatest(count(*), 1)::int as n from chairs where shop_id = p_shop),
  slots as (
    select (p_day + make_interval(mins => m)) at time zone 'Africa/Cairo' as at
    from generate_series(9 * 60, 23 * 60 + 30, 30) m
  )
  select coalesce(jsonb_agg(jsonb_build_object('at', s.at, 'free', greatest(cap.n - slot_taken(p_shop, s.at), 0)) order by s.at), '[]'::jsonb)
  from slots s, cap
  where s.at >= now() + interval '30 minutes' and s.at <= now() + interval '14 days'
$$;

/** Gives a whole request its numbers and queue places — or, for a future time, confirms it as 'booked'. */
create or replace function accept_request(p_request uuid) returns int[]
language plpgsql security definer set search_path = public as $$
declare sid uuid; cust uuid; n int; t record; no_ int; full_msg text; s shops; nos int[] := '{}'; at_ timestamptz;
begin
  select shop_id, customer_id, scheduled_at into sid, cust, at_ from tickets where group_id = p_request and status = 'requested' limit 1;
  select count(*) into n from tickets where group_id = p_request and status = 'requested';
  select * into s from shops where id = sid;
  full_msg := take_tickets(sid, n);
  if full_msg is not null then raise exception '%', full_msg using errcode = 'P0001'; end if;

  if at_ is not null and at_ > now() + interval '15 minutes' then
    update tickets set status = 'booked', responded_at = now() where group_id = p_request and status = 'requested';
    perform notify_user(cust, sid, 'ok', 'المحل أكد ميعادك',
      format('ميعادك في %s يوم %s. رقم دورك بيظهر قبل الميعاد بربع ساعة.', s.name,
             to_char(at_ at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI')));
    return '{}';
  end if;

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
    case when shop_mode(sid) = 'simple'
      then format('رقمك %s في %s. المحل هيكلمك على موبايلك.', array_to_string(array(select '#' || x from unnest(nos) x), ' و'), s.name)
      else format('رقمك %s في %s. هنقولك تتحرك امتى.', array_to_string(array(select '#' || x from unnest(nos) x), ' و'), s.name) end);
  perform settle_shop(sid, now());
  return nos;
end $$;
revoke all on function accept_request(uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function accept_request(uuid) from anon, authenticated';
  end if;
end $$;

/** Booking now (p_at null) or for a chosen time (p_at). Auto-accepted when the shop turned that on. */
drop function if exists book(uuid, jsonb, uuid, text, int, text);
create or replace function book(p_shop uuid, p_members jsonb, p_pref_chair uuid default null,
                                p_mode text default 'walk', p_travel_min int default 10, p_request_id text default null,
                                p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u uuid := require_user(); p profiles; s shops; grp uuid := gen_random_uuid();
  m jsonb; k text; keys text[]; dur int; price int; n int; i int := 0; t tickets; out_ids uuid[] := '{}';
  prev jsonb; res jsonb; nos int[]; auto boolean := false; slot timestamptz; cap int;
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
  if exists (select 1 from tickets where customer_id = u and status in ('requested', 'booked', 'queued', 'called', 'serving', 'done')) then
    raise exception 'عندك حجز شغال بالفعل.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) not between 1 and 5 then
    raise exception 'عدد الأفراد من 1 لـ 5.' using errcode = 'P0001';
  end if;
  if p_mode not in ('walk', 'car') then raise exception 'طريقة المجي مش مظبوطة.' using errcode = 'P0001'; end if;
  s := lock_shop(p_shop);
  if not shop_bookable(p_shop) then raise exception 'المحل ده مش بياخد حجوزات من احلقلي دلوقتي.' using errcode = 'P0001'; end if;
  n := jsonb_array_length(p_members);
  if p_at is null then
    if not s.is_open then raise exception 'المحل مقفول دلوقتي. تقدر تختار ميعاد بعدين.' using errcode = 'P0001'; end if;
  else
    slot := slot_of(p_at);
    if slot < now() + interval '30 minutes' or slot > now() + interval '14 days' then
      raise exception 'اختار ميعاد بعد نص ساعة على الأقل، وفي خلال أسبوعين.' using errcode = 'P0001';
    end if;
    select greatest(count(*), 1) into cap from chairs where shop_id = p_shop;
    if slot_taken(p_shop, slot) + n > cap then
      raise exception 'الميعاد ده اتملى. اختار ساعة تانية.' using errcode = 'P0001';
    end if;
  end if;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
  end if;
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
                         duration_min, price, preferred_chair_id, queue_pos, travel_mode, travel_min, checked_in, status, requested_at, scheduled_at)
    values (p_shop, u, grp, i, n, null,
            case when n > 1 then p.full_name || ' · فرد ' || i else p.full_name end, p.phone, 'app', keys,
            dur, price, p_pref_chair, null, p_mode, greatest(0, least(240, p_travel_min)), false, 'requested', now(), slot)
    returning * into t;
    out_ids := out_ids || t.id;
  end loop;

  if s.auto_accept and shop_mode(p_shop) = 'system' then
    begin
      nos := accept_request(grp);
      auto := true;
    exception when others then auto := false;   -- plan full: stays a request for the barber to decide
    end;
  end if;

  if auto then
    perform notify_user(s.owner_id, p_shop, 'bell', case when slot is null then 'حجز جديد اتقبل تلقائي' else 'ميعاد جديد اتأكد تلقائي' end,
      format('%s حجز%s%s.', p.full_name, case when n > 1 then format(' لـ %s أفراد', n) else '' end,
             case when slot is null then ' · رقم ' || array_to_string(array(select '#' || x from unnest(nos) x), ' و')
                  else ' يوم ' || to_char(slot at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI') end));
    res := jsonb_build_object('request_id', grp, 'ticket_ids', to_jsonb(out_ids),
                              'status', case when slot is null then 'accepted' else 'booked' end, 'numbers', to_jsonb(nos));
  else
    perform notify_user(s.owner_id, p_shop, 'bell', case when slot is null then 'طلب حجز جديد' else 'طلب ميعاد جديد' end,
      format('%s عايز يحجز%s%s. اقبل أو ارفض من «الطلبات».', p.full_name, case when n > 1 then format(' لـ %s أفراد', n) else '' end,
             case when slot is null then '' else ' يوم ' || to_char(slot at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI') end));
    perform notify_user(u, p_shop, 'info', 'طلبك اتبعت للمحل', 'الطلب قيد التأكيد لحد ما الحلاق يرد. هنبلغك أول ما يرد.');
    res := jsonb_build_object('request_id', grp, 'ticket_ids', to_jsonb(out_ids), 'status', 'requested');
  end if;
  if p_request_id is not null then
    insert into booking_requests (request_id, customer_id, result) values (p_request_id, u, res);
  end if;
  return res;
end $$;

/** Customer withdraws a request, cancels a confirmed appointment, or cancels a ticket. */
create or replace function cancel(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets := my_ticket_locked(p_ticket);
begin
  if t.status = 'requested' then
    update tickets set status = 'cancelled', responded_at = now() where group_id = t.group_id and status = 'requested';
    return;
  end if;
  if t.status = 'booked' then
    update tickets set status = 'cancelled' where group_id = t.group_id and status = 'booked';
    perform notify_user((select owner_id from shops where id = t.shop_id), t.shop_id, 'warn', 'ميعاد اتلغى',
      format('%s لغى ميعاد %s.', t.name, to_char(t.scheduled_at at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI')));
    return;
  end if;
  if t.status not in ('queued', 'called') then return; end if;
  update chairs set status = 'free', ticket_id = null, grace_until = null where ticket_id = t.id;
  update tickets set status = 'cancelled', chair_id = null where id = t.id;
  perform settle_shop(t.shop_id, now());
end $$;

/**
 * Every minute: close unanswered requests (10 minutes for «now»; for a future time up to an hour,
 * and never past 15 minutes before it), and move confirmed appointments that are 15 minutes away
 * to the front of the live queue with their numbers.
 */
create or replace function requests_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; t record; no_ int; front int; nos int[];
begin
  for r in
    select group_id, min(customer_id::text)::uuid as cust, min(shop_id::text)::uuid as sid from tickets
    where status = 'requested'
      and ((scheduled_at is null and requested_at < now() - interval '10 minutes')
        or (scheduled_at is not null and (requested_at < now() - interval '60 minutes' or scheduled_at < now() + interval '15 minutes')))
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

/** The shop's open requests (with the chosen time, if any). */
create or replace function shop_requests(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(r order by r->>'requested_at') from (
      select jsonb_build_object('request_id', t.group_id, 'name', min(p.full_name), 'phone', min(p.phone), 'people', count(*),
                                'requested_at', min(t.requested_at), 'scheduled_at', min(t.scheduled_at),
                                'price', sum(t.price), 'duration_min', sum(t.duration_min),
                                'members', jsonb_agg(jsonb_build_object('services', to_jsonb(t.services), 'price', t.price) order by t.group_index)) as r
      from tickets t left join profiles p on p.id = t.customer_id
      where t.shop_id = p_shop and t.status = 'requested'
      group by t.group_id) x), '[]'::jsonb);
end $$;

/** Accepted customers still to serve, and confirmed appointments (staff only). */
create or replace function shop_accepted(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'no', t.no, 'name', t.name, 'phone', coalesce(p.phone, t.phone),
                                        'services', to_jsonb(t.services), 'price', t.price, 'status', t.status,
                                        'scheduled_at', t.scheduled_at, 'accepted_at', t.responded_at)
                     order by (t.status = 'booked'), coalesce(t.scheduled_at, t.responded_at), t.queue_pos)
    from tickets t left join profiles p on p.id = t.customer_id
    where t.shop_id = p_shop and t.status in ('booked', 'queued', 'called', 'serving')), '[]'::jsonb);
end $$;

/** Staff can also close a confirmed appointment (e.g. the customer called to cancel). */
create or replace function shop_close_ticket(p_ticket uuid, p_outcome text) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  if p_outcome not in ('done', 'no_show', 'cancel') then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  perform lock_shop(t.shop_id);
  select * into t from tickets where id = p_ticket;
  if p_outcome = 'cancel' then
    if t.status <> 'booked' then return; end if;
    update tickets set status = 'cancelled' where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل لغى ميعادك', 'كلّم المحل أو احجز ميعاد تاني.');
    return;
  end if;
  if t.status not in ('queued', 'called', 'serving') then return; end if;
  update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null where ticket_id = t.id;
  if p_outcome = 'done' then
    update tickets set status = 'paid', finished_at = now(), pay_method = 'cash', paid_total = t.price, chair_id = null where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'ok', 'نعيمًا!', 'خلصت الحلاقة. قيّم المحل من الأبليكيشن.');
  else
    update tickets set status = 'no_show', chair_id = null where id = t.id;
    update profiles set no_shows = no_shows + 1 where id = t.customer_id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل سجلك غياب', 'الحجز اتلغى عشان مجتش.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;
