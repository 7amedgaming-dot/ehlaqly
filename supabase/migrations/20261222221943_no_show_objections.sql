-- Booking Rules V4, 2.3 (docs/BOOKING_RULES_V4.md): the customer objects to a no-show and the team decides.
-- One objection per booking (a group is one booking), a fixed list of reasons and no free text, so nothing personal is stored.
-- The brief: no automatic stop while a dispute is open. So an open or accepted objection leaves the no-show out of the
-- 3-in-30-days rule; a rejected one counts again. The rule itself and the booking's status do not change.

create table no_show_objections (
  -- the booking's group_id, or the ticket's own id: the customer is read from the tickets (a guest's bookings can move to an account)
  booking_id uuid primary key,
  shop_id uuid not null references shops (id) on delete cascade,
  reason text not null check (reason in ('came', 'closed', 'changed', 'technical')),
  created_at timestamptz not null default now(),
  accepted boolean,
  decided_at timestamptz,
  decided_by uuid references profiles (id) on delete set null,
  check ((accepted is null) = (decided_at is null))
);
create index no_show_objections_open on no_show_objections (created_at) where accepted is null;
create index no_show_objections_shop on no_show_objections (shop_id);
create index no_show_objections_decider on no_show_objections (decided_by) where decided_by is not null;
alter table no_show_objections enable row level security;
revoke all on no_show_objections from public, anon, authenticated;
create trigger platform_audit after update on no_show_objections for each row execute function platform_audit_row('always', 'booking_id');

-- live version: 20261126000000_shop_growth.sql, plus the objections
create or replace function no_show_pause_until(p_customer uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when count(*) >= 3 then max(coalesce(called_at, created_at)) + interval '7 days' end
  from tickets t where customer_id = p_customer and status = 'no_show' and coalesce(called_at, created_at) > now() - interval '30 days'
    and not exists (select 1 from no_show_objections o where o.booking_id = coalesce(t.group_id, t.id) and o.accepted is distinct from false)
$$;

-- Internal: the caller's own missed booking through احلقلي, and when it was recorded (the log starts on 2026-12-22).
create function my_missed_booking(p_booking uuid) returns table (shop_id uuid, missed_at timestamptz)
language sql stable security definer set search_path = public as $$
  select t.shop_id, coalesce((select max(l.at) from booking_status_log l where l.booking_id = p_booking and l.to_status = 'no_show'),
                             max(greatest(t.called_at, t.scheduled_at, t.created_at)))
  from tickets t where (t.group_id = p_booking or t.id = p_booking) and t.customer_id = auth.uid() and t.source = 'app' and t.status = 'no_show'
  group by t.shop_id
$$;

create function my_no_show_objection(p_booking uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare m record; o no_show_objections;
begin
  perform require_user();
  select * into m from my_missed_booking(p_booking);
  if m.shop_id is null then return null; end if;
  select * into o from no_show_objections where booking_id = p_booking;
  return case when o.booking_id is null then case when m.missed_at > now() - interval '14 days' then 'can' else 'late' end
              when o.accepted is null then 'open' when o.accepted then 'accepted' else 'rejected' end;
end $$;

create function no_show_object(p_booking uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  perform require_user();
  if coalesce(p_reason, '') not in ('came', 'closed', 'changed', 'technical') then
    raise exception 'اختار سبب الاعتراض.' using errcode = 'P0001';
  end if;
  select * into m from my_missed_booking(p_booking);
  if m.shop_id is null then raise exception 'الحجز ده مش مسجّل غياب عليك.' using errcode = 'P0001'; end if;
  if m.missed_at <= now() - interval '14 days' then raise exception 'الاعتراض متاح لحد 14 يوم من الحجز.' using errcode = 'P0001'; end if;
  -- a second tap changes nothing
  insert into no_show_objections (booking_id, shop_id, reason) values (p_booking, m.shop_id, p_reason) on conflict do nothing;
end $$;

-- What the team needs to decide: who recorded the no-show, when, and whether it was early or the customer had arrived.
create function admin_no_show_objections() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('bookings.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return jsonb_build_object(
    'open', (select count(*) from no_show_objections where accepted is null),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.accepted is null desc, x.created_at) from (
      select o.booking_id as id, o.reason, o.created_at, o.accepted, o.decided_at, d.full_name as decided_by, s.name as shop, s.shop_code,
        b.customer, b.people, b.booking_no, b.scheduled_at, b.booked_at, l.at as missed_at, l.actor, l.early, l.arrived,
        -- the customer's other missed bookings in the last 30 days
        (select count(distinct coalesce(t.group_id, t.id)) from tickets t where t.customer_id = b.customer_id and t.status = 'no_show'
           and coalesce(t.group_id, t.id) <> o.booking_id and t.created_at > now() - interval '30 days') as other_missed
      from (select * from no_show_objections order by accepted is null desc, coalesce(decided_at, created_at) desc limit 50) o
      join shops s on s.id = o.shop_id left join profiles d on d.id = o.decided_by
      join lateral (select (array_agg(t.customer_id))[1] as customer_id, min(t.name) as customer, count(*) as people, min(t.booking_no) as booking_no,
                           min(t.scheduled_at) as scheduled_at, min(t.created_at) as booked_at
                    from tickets t where t.group_id = o.booking_id or t.id = o.booking_id) b on true
      left join lateral (select x.at, x.actor, x.early, x.arrived from booking_status_log x
                         where x.booking_id = o.booking_id and x.to_status = 'no_show' order by x.at desc limit 1) l on true) x), '[]'::jsonb));
end $$;

create function admin_no_show_decide(p_booking uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare o no_show_objections; customer uuid; missed int; shop_name text;
begin
  if not platform_can('moderation') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_accept is null then raise exception 'اختار قبول أو رفض.' using errcode = 'P0001'; end if;
  select * into o from no_show_objections where booking_id = p_booking for update;
  if o.booking_id is null or o.accepted is not null then raise exception 'الاعتراض ده اتراجع بالفعل.' using errcode = 'P0001'; end if;
  select (array_agg(customer_id))[1], count(*) filter (where status = 'no_show') into customer, missed
    from tickets where group_id = p_booking or id = p_booking;
  if customer = auth.uid() then raise exception 'مينفعش تراجع اعتراضك بنفسك.' using errcode = 'P0001'; end if;
  update no_show_objections set accepted = p_accept, decided_at = now(), decided_by = auth.uid() where booking_id = p_booking;
  select name into shop_name from shops where id = o.shop_id;
  if p_accept then
    -- the count every shop sees next to his requests
    update profiles set no_shows = greatest(no_shows - missed, 0) where id = customer;
    perform notify_user(customer, o.shop_id, 'ok', 'اعتراضك اتقبل', 'الغياب في ' || shop_name || ' مش محسوب عليك.');
  else
    perform notify_user(customer, o.shop_id, 'warn', 'اعتراضك اترفض', 'راجعنا الحجز في ' || shop_name || '، والغياب لسه محسوب.');
  end if;
end $$;

-- live version: 20261222132146_booking_status_log.sql, plus the objections
create or replace function booking_quality_numbers(p_from timestamptz, p_to timestamptz, p_governorate text, p_plan text) returns jsonb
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
    'objected', count(o.booking_id), 'objected_open', count(o.booking_id) filter (where o.verdict is null),
    'objected_accepted', count(o.booking_id) filter (where o.verdict),
    'customer_late', count(*) filter (where customer_late), 'shop_late', count(*) filter (where shop_late),
    'reply_avg', round(avg(reply_min), 1),
    'reply_median', round((percentile_cont(0.5) within group (order by reply_min))::numeric, 1))
  from booking_quality_rows(p_from, p_to, p_governorate, p_plan) q
    left join (select booking_id, accepted as verdict from no_show_objections) o on o.booking_id = q.booking_id
$$;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function my_missed_booking(uuid), my_no_show_objection(uuid), no_show_object(uuid, text), admin_no_show_objections(),
      admin_no_show_decide(uuid, boolean) from public, anon, authenticated;
    grant execute on function my_no_show_objection(uuid), no_show_object(uuid, text), admin_no_show_objections(),
      admin_no_show_decide(uuid, boolean) to authenticated;
  end if;
end $$;
