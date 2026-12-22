-- Booking Rules V4, stage 2 (docs/BOOKING_RULES_V4.md): record who changed a booking and when, and measure it.
-- Observation only: nothing here blocks, warns or ranks anybody. No history is invented: the log starts empty.

-- ============================================================ the log
create table booking_status_log (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references tickets (id) on delete cascade,
  booking_id uuid not null,
  shop_id uuid not null references shops (id) on delete cascade,
  from_status text,
  to_status text not null,
  actor text not null check (actor in ('customer', 'shop', 'admin', 'system')),
  -- the worker or admin; never the customer (the ticket already says who booked)
  actor_id uuid references profiles (id) on delete set null,
  -- no-show only: recorded before the appointment (or the call) plus the shop's grace minutes
  early boolean,
  -- no-show only: the customer had said «وصلت» or was checked in
  arrived boolean,
  at timestamptz not null default now()
);
create index booking_status_log_booking on booking_status_log (booking_id, at);
create index booking_status_log_ticket on booking_status_log (ticket_id);
create index booking_status_log_shop on booking_status_log (shop_id, at desc);
create index booking_status_log_actor on booking_status_log (actor_id) where actor_id is not null;
alter table booking_status_log enable row level security;
revoke all on booking_status_log from public, anon, authenticated;

create function booking_status_log_add() returns trigger
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); who text; due timestamptz; grace interval;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
  who := case
    when u is null or new.status = 'expired' then 'system'
    -- auto-accept runs inside the customer's own request: the system answered, not the customer
    when u = new.customer_id and new.status in ('booked', 'queued') and new.confirmed_at = new.created_at then 'system'
    when u = new.customer_id and new.status in ('requested', 'booked', 'queued', 'cancelled') then 'customer'
    when exists (select 1 from shops where id = new.shop_id and owner_id = u)
      or exists (select 1 from chairs where shop_id = new.shop_id and profile_id = u) then 'shop'
    when platform_role(u) is not null then 'admin'
    -- somebody else's tap moved the queue along
    else 'system' end;
  if new.status = 'no_show' then
    select make_interval(mins => grace_minutes) into grace from shops where id = new.shop_id;
    due := coalesce(new.scheduled_at, new.called_at) + grace;
  end if;
  insert into booking_status_log (ticket_id, booking_id, shop_id, from_status, to_status, actor, actor_id, early, arrived)
  values (new.id, coalesce(new.group_id, new.id), new.shop_id, case when tg_op = 'UPDATE' then old.status end, new.status, who,
          case when who in ('shop', 'admin') then u end,
          case when new.status = 'no_show' then due is null or now() < due end,
          case when new.status = 'no_show' then new.checked_in or new.arrival is not distinct from 'arrived' end);
  return null;
end $$;
revoke execute on function booking_status_log_add() from public, anon, authenticated;
-- Only bookings made through احلقلي: a walk-in or desk booking is the shop's own business.
create trigger tickets_status_log after insert or update of status on tickets
  for each row when (new.source = 'app') execute function booking_status_log_add();

-- ============================================================ an appointment is never missed before its time
-- live version: 20261115000000_init.sql. An appointment joins the queue 15 minutes early, so two misses in a row
-- could cancel it (and count as a no-show) before the appointment plus the grace. Until then it only goes back in line.
create or replace function expire_grace(p_chair uuid, p_now timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs; t tickets;
begin
  select * into c from chairs where id = p_chair;
  select * into t from tickets where id = c.ticket_id;
  update chairs set status = 'free', ticket_id = null, grace_until = null where id = c.id;
  if t.id is null then return; end if;
  if not t.grace_used
     or p_now < t.scheduled_at + (select make_interval(mins => grace_minutes) from shops where id = t.shop_id) then
    update tickets set status = 'queued', grace_used = true, chair_id = null, called_at = null,
      queue_pos = (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = t.shop_id)
      where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'فاتك الدور', 'عدّت المهلة ومجتش، فرجعناك آخر الدور. أول ما توصل دوس «وصلت المحل».');
  else
    update tickets set status = 'no_show', chair_id = null where id = t.id;
    update profiles set no_shows = no_shows + 1 where id = t.customer_id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'اتلغى دورك', 'مجتش مرتين في المهلة، فاتلغى الحجز.');
  end if;
end $$;

-- ============================================================ the numbers
-- One row per booking (a group of three is one booking), placed in the day it was made, with one final result.
create function booking_quality_rows(p_from timestamptz, p_to timestamptz, p_governorate text, p_plan text)
returns table (booking_id uuid, shop_id uuid, governorate text, result text, accepted boolean, auto boolean,
               reply_min numeric, customer_late boolean, shop_late boolean, cancelled_by text, early boolean, arrived boolean)
language sql stable security definer set search_path = public as $$
  with b as (
    select coalesce(t.group_id, t.id) as bid, (array_agg(t.shop_id))[1] as sid,
      case when bool_or(t.status = 'requested') then 'waiting'
           when bool_or(t.status in ('booked', 'queued', 'called', 'serving')) then 'live'
           when bool_or(t.status in ('done', 'paid')) then 'done'
           when bool_or(t.status = 'no_show') then 'no_show'
           when bool_or(t.status = 'cancelled') then 'cancelled'
           else min(t.status) end as res,
      bool_or(t.confirmed_at is not null or t.status not in ('requested', 'rejected', 'expired', 'cancelled')) as acc,
      coalesce(bool_or(t.confirmed_at = t.created_at), false) as aut,
      min(t.created_at) as made, min(t.requested_at) as asked, min(t.responded_at) as answered,
      bool_or(t.late_at is not null) as c_late, bool_or(t.staff_late_at is not null) as s_late
    from tickets t
    where t.source = 'app' and t.created_at >= p_from and t.created_at < p_to
    group by 1)
  select b.bid, b.sid, s.governorate,
    case when b.res = 'cancelled' and not b.acc then 'withdrawn' else b.res end, b.acc, b.aut,
    -- a proposed time is an answer too, and it moves requested_at to that moment
    case when not b.aut and (b.acc or b.res = 'rejected')
      then round((extract(epoch from (case when b.asked > b.made then b.asked else b.answered end) - b.made) / 60)::numeric, 1) end,
    b.c_late, b.s_late,
    case when b.res = 'cancelled' and b.acc then coalesce(l.who, 'unknown') end, l.early, l.arrived
  from b join shops s on s.id = b.sid left join subscriptions su on su.shop_id = s.id
  left join lateral (select max(x.actor) filter (where x.to_status = 'cancelled') as who,
                            bool_or(x.early) as early, bool_or(x.arrived) as arrived
                     from booking_status_log x where x.booking_id = b.bid) l on true
  where not is_test_shop(b.sid)
    and (p_governorate is null or s.governorate = p_governorate) and (p_plan is null or su.plan = p_plan)
$$;
revoke execute on function booking_quality_rows(timestamptz, timestamptz, text, text) from public, anon, authenticated;

create function booking_quality_numbers(p_from timestamptz, p_to timestamptz, p_governorate text, p_plan text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'total', count(*), 'waiting', count(*) filter (where result = 'waiting'), 'live', count(*) filter (where result = 'live'),
    'withdrawn', count(*) filter (where result = 'withdrawn'),
    'rejected', count(*) filter (where result = 'rejected'), 'expired', count(*) filter (where result = 'expired'),
    'accepted', count(*) filter (where accepted), 'auto', count(*) filter (where auto),
    -- what the shop itself had to answer: accepted by hand + rejected + left without an answer
    'answerable', count(*) filter (where (accepted and not auto) or result in ('rejected', 'expired')),
    'cancelled', count(*) filter (where result = 'cancelled'),
    'cancelled_customer', count(*) filter (where cancelled_by = 'customer'),
    'cancelled_shop', count(*) filter (where cancelled_by = 'shop'),
    'cancelled_other', count(*) filter (where cancelled_by in ('admin', 'system')),
    'cancelled_unknown', count(*) filter (where cancelled_by = 'unknown'),
    'done', count(*) filter (where result = 'done'), 'no_show', count(*) filter (where result = 'no_show'),
    'no_show_early', count(*) filter (where result = 'no_show' and early),
    'no_show_arrived', count(*) filter (where result = 'no_show' and arrived),
    'customer_late', count(*) filter (where customer_late), 'shop_late', count(*) filter (where shop_late),
    'reply_avg', round(avg(reply_min), 1),
    'reply_median', round((percentile_cont(0.5) within group (order by reply_min))::numeric, 1))
  from booking_quality_rows(p_from, p_to, p_governorate, p_plan)
$$;
revoke execute on function booking_quality_numbers(timestamptz, timestamptz, text, text) from public, anon, authenticated;

create function admin_booking_quality(p_from date, p_to date, p_governorate text default null, p_plan text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t0 timestamptz := p_from::timestamp at time zone 'Africa/Cairo';
  t1 timestamptz := (p_to + 1)::timestamp at time zone 'Africa/Cairo';
  before0 timestamptz := (p_from - (p_to - p_from + 1))::timestamp at time zone 'Africa/Cairo';
  gov text := nullif(p_governorate, ''); pl text := nullif(p_plan, '');
begin
  if not platform_can('bookings.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'المدة مش مظبوطة.' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'from', p_from, 'to', p_to, 'at', now(),
    'log_since', (select min(at) from booking_status_log),
    'now', booking_quality_numbers(t0, t1, gov, pl),
    'before', booking_quality_numbers(before0, t0, gov, pl),
    'min_sample', 10,
    -- every source (walk-ins too): the waiting time, what is late now and where bookings came from
    'all', admin_booking_report(p_from, p_to) - 'by_day' - 'by_status',
    -- Not a score: only what the shop left unanswered or cancelled after accepting. A rejection is not counted against it.
    'shops', coalesce((select jsonb_agg(to_jsonb(x) order by x.missed::numeric / x.requests desc, x.requests desc) from (
        select r.shop_id as id, s.name, s.shop_code as code, count(*) as requests,
               count(*) filter (where r.result = 'expired') as expired,
               count(*) filter (where r.cancelled_by = 'shop') as shop_cancelled,
               count(*) filter (where r.result = 'expired' or r.cancelled_by = 'shop') as missed,
               count(*) filter (where r.result = 'rejected') as rejected,
               count(*) filter (where r.result = 'no_show') as no_show,
               round((percentile_cont(0.5) within group (order by r.reply_min))::numeric, 1) as reply_median
        from booking_quality_rows(t0, t1, gov, pl) r join shops s on s.id = r.shop_id
        where r.result not in ('waiting', 'withdrawn') and s.deleted_at is null
        group by r.shop_id, s.name, s.shop_code
        having count(*) >= 10 and count(*) filter (where r.result = 'expired' or r.cancelled_by = 'shop') > 0
        order by count(*) filter (where r.result = 'expired' or r.cancelled_by = 'shop')::numeric / count(*) desc, count(*) desc
        limit 20) x), '[]'::jsonb),
    'governorates', coalesce((select jsonb_agg(to_jsonb(x) order by x.total desc) from (
        select r.governorate as code, g.name, count(*) as total, count(*) filter (where r.result = 'done') as done,
               count(*) filter (where r.result = 'expired') as expired, count(*) filter (where r.result = 'no_show') as no_show
        from booking_quality_rows(t0, t1, gov, pl) r left join eg_governorates g on g.code = r.governorate
        group by r.governorate, g.name) x), '[]'::jsonb),
    -- Customers by missed bookings in the last 30 days (now, whatever the period), and what today's live rule
    -- (3 missed people in 30 days = 7 days without booking) does with them.
    'watch', (select jsonb_build_object(
        'one', count(*) filter (where missed = 1), 'two', count(*) filter (where missed = 2),
        'three', count(*) filter (where missed = 3), 'more', count(*) filter (where missed > 3),
        'paused', count(*) filter (where paused), 'paused_under_three', count(*) filter (where paused and missed < 3))
      from (select customer_id, count(distinct coalesce(group_id, id)) as missed,
                   coalesce(no_show_pause_until(customer_id) > now(), false) as paused
            from tickets where status = 'no_show' and source = 'app' and customer_id is not null
              and coalesce(called_at, created_at) > now() - interval '30 days' and not is_test_shop(shop_id)
            group by customer_id) c),
    'filters', jsonb_build_object(
      'governorates', (select jsonb_agg(jsonb_build_object('code', code, 'name', name) order by sort) from eg_governorates),
      'plans', (select jsonb_agg(jsonb_build_object('key', key, 'name', name) order by tier desc) from plans where public_listing)));
end $$;
revoke execute on function admin_booking_quality(date, date, text, text) from public, anon, authenticated;
grant execute on function admin_booking_quality(date, date, text, text) to authenticated;

-- live version: 20261214052730_shop_code_on_bookings_receipts_support.sql, plus «changes» (who did what)
create or replace function admin_booking_detail(p_ticket uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t tickets;
begin
  if not platform_can('bookings.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into t from tickets where id = p_ticket or group_id = p_ticket order by group_index nulls first limit 1;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'id', t.id, 'group_id', t.group_id, 'no', t.no, 'booking_no', t.booking_no, 'shop_id', t.shop_id,
    'shop', (select name from shops where id = t.shop_id), 'shop_code', (select shop_code from shops where id = t.shop_id), 'source', t.source, 'status', t.status,
    'customer', nullif(split_part(btrim(t.name), ' ', 1), ''),
    'phone_last4', case when t.phone is null then null else right(regexp_replace(t.phone, '\D', '', 'g'), 4) end,
    'barber', (select barber_name from chairs where id = coalesce(t.chair_id, t.preferred_chair_id)),
    'services', t.services, 'duration_min', t.duration_min, 'price', t.price, 'wait_min', t.initial_wait_min,
    'scheduled_at', t.scheduled_at, 'reason', t.reject_reason, 'late', (t.status in ('requested', 'booked') and t.scheduled_at < now()),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'no', x.no, 'status', x.status) order by x.group_index), '[]'::jsonb)
               from tickets x where t.group_id is not null and x.group_id = t.group_id),
    -- who changed the status; a group moves together, so one line per step
    'changes', (select coalesce(jsonb_agg(to_jsonb(x) order by x.at, x.id), '[]'::jsonb) from (
        select min(l.id) as id, l.to_status as status, l.actor, l.at, bool_or(l.early) as early, bool_or(l.arrived) as arrived, count(*) as people
        from booking_status_log l where l.booking_id = coalesce(t.group_id, t.id)
        group by l.to_status, l.actor, l.at) x),
    -- what happened, from the times the booking flow already records
    'timeline', (select coalesce(jsonb_agg(jsonb_build_object('step', k, 'at', v) order by v), '[]'::jsonb) from (values
        ('created', t.created_at), ('requested', t.requested_at), ('proposed', t.proposed_at), ('responded', t.responded_at),
        ('reminded', t.reminded_at), ('late', t.late_at), ('called', t.called_at), ('started', t.started_at),
        ('finished', t.finished_at), ('pay_confirmed', t.pay_confirmed_at)) x(k, v) where v is not null),
    'admin_actions', (select coalesce(jsonb_agg(jsonb_build_object('at', l.at, 'by', coalesce(p.full_name, ''), 'reason', l.after ->> 'reason') order by l.id), '[]'::jsonb)
               from platform_audit_log l left join profiles p on p.id = l.actor
               where l.target_table = 'tickets' and l.target_id in (t.id::text, t.group_id::text)));
end $$;
