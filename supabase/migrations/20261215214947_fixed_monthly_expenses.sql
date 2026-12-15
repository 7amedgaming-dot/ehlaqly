-- Admin OS 4.0 A4-05c (owner decision 2026-12-15, issue #510): an expense is either fixed monthly or one-off.
-- A fixed monthly expense is a schedule (name, category, amount, treasury, due day, start month, reminder days).
-- A due month is only a commitment: nothing reaches the ledger or a treasury until someone records the payment,
-- which inserts one ordinary platform_expenses row (so the existing ledger trigger posts it) tied to
-- (schedule, month). At most one live payment per schedule and month; voiding it frees the month again.
-- Changing a schedule changes future months only: a recorded payment keeps its own amount, treasury and day.
-- Stopping a schedule never touches its payments. Older expenses stay one-off (schedule_id null); nothing is
-- reclassified or posted backwards by itself.

create table if not exists platform_expense_schedules (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 80),
  category text not null check (category in ('hosting', 'messaging', 'ads', 'domain', 'tools', 'salaries', 'other')),
  amount numeric(12, 2) not null check (amount > 0 and amount <= 100000000),
  treasury text references platform_treasuries (key),
  due_day smallint not null check (due_day between 1 and 31),
  starts_on date not null check (starts_on = date_trunc('month', starts_on)::date),
  remind_days smallint not null default 3 check (remind_days between 0 and 15),
  active boolean not null default true,
  stopped_on date,   -- the day it was stopped; null while it runs
  request_id uuid unique,
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  updated_by uuid references profiles (id),
  updated_at timestamptz not null default now()
);
alter table platform_expense_schedules enable row level security;
revoke all on table platform_expense_schedules from public, anon, authenticated;

-- What a schedule owes from a month on (its amount, treasury and due day). A change adds a row for the coming
-- dues, so a month that was already due keeps the terms it was due under.
create table if not exists platform_expense_terms (
  schedule_id uuid not null references platform_expense_schedules (id),
  starts_on date not null check (starts_on = date_trunc('month', starts_on)::date),
  amount numeric(12, 2) not null check (amount > 0 and amount <= 100000000),
  treasury text references platform_treasuries (key),
  due_day smallint not null check (due_day between 1 and 31),
  primary key (schedule_id, starts_on)
);
alter table platform_expense_terms enable row level security;
revoke all on table platform_expense_terms from public, anon, authenticated;

-- a month the admin chose not to pay (the service was off, say); it is not money and can be undone
create table if not exists platform_expense_skips (
  schedule_id uuid not null references platform_expense_schedules (id),
  period date not null check (period = date_trunc('month', period)::date),
  reason text not null check (length(reason) between 3 and 160),
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  primary key (schedule_id, period)
);
alter table platform_expense_skips enable row level security;
revoke all on table platform_expense_skips from public, anon, authenticated;

alter table platform_expenses add column if not exists schedule_id uuid references platform_expense_schedules (id);
alter table platform_expenses add column if not exists period date;
alter table platform_expenses drop constraint if exists platform_expenses_period_check;
alter table platform_expenses add constraint platform_expenses_period_check
  check ((schedule_id is null) = (period is null) and (period is null or period = date_trunc('month', period)::date));
create unique index if not exists platform_expenses_schedule_month on platform_expenses (schedule_id, period)
  where schedule_id is not null and voided_at is null;

-- live version: 20261215050134_platform_treasuries_ui.sql; the schedule and month are as fixed as the rest
create or replace function platform_expenses_guard() returns trigger language plpgsql as $$
begin
  if old.voided_at is not null then raise exception 'المصروف ده ملغي ومبيتعدلش.' using errcode = 'P0001'; end if;
  if (new.day, new.category, new.amount, new.note, new.created_by, new.created_at, new.request_id, new.treasury, new.schedule_id, new.period)
     is distinct from (old.day, old.category, old.amount, old.note, old.created_by, old.created_at, old.request_id, old.treasury, old.schedule_id, old.period)
     or new.voided_at is null or new.voided_by is null or new.void_reason is null then
    raise exception 'المصروف مبيتعدلش. تقدر تلغيه بسبب.' using errcode = 'P0001';
  end if;
  return new;
end $$;

/** Internal: the due date of a schedule's month; 29–31 fall on the month's last day when it is shorter. */
create or replace function platform_expense_due(p_period date, p_due_day int) returns date
language sql immutable set search_path = public as $$
  select (p_period + (least(p_due_day, extract(day from (p_period + interval '1 month' - interval '1 day'))::int) - 1))::date
$$;

/**
 * Add (p_id null) or change a fixed monthly expense. A new amount, treasury or due day applies to coming dues only:
 * from this month if it is not past due yet, otherwise from next month. A month already past due keeps its terms.
 */
create or replace function admin_expense_schedule_save(p_id uuid, p_name text, p_category text, p_amount numeric, p_treasury text,
                                                       p_due_day int, p_starts_on date, p_remind_days int default 3,
                                                       p_request uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare nm text := trim(coalesce(p_name, '')); id_ uuid; by_ uuid; first date := date_trunc('month', p_starts_on)::date;
        today date := (now() at time zone 'Africa/Cairo')::date; eff date; due_now int; s platform_expense_schedules;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if length(nm) not between 2 and 80 then raise exception 'اكتب اسم المصروف.' using errcode = 'P0001'; end if;
  if p_category not in ('hosting', 'messaging', 'ads', 'domain', 'tools', 'salaries', 'other') then raise exception 'اختار النوع.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 or p_amount <> round(p_amount, 2) then
    raise exception 'اكتب المبلغ.' using errcode = 'P0001';
  end if;
  if p_due_day is null or p_due_day not between 1 and 31 then raise exception 'اختار يوم الاستحقاق من 1 لـ 31.' using errcode = 'P0001'; end if;
  if first is null then raise exception 'اختار شهر البداية.' using errcode = 'P0001'; end if;
  if coalesce(p_remind_days, 3) not between 0 and 15 then raise exception 'التنبيه من 0 لـ 15 يوم قبل الاستحقاق.' using errcode = 'P0001'; end if;
  if p_treasury is not null then perform platform_treasury_usable(p_treasury); end if;
  if p_id is null then
    insert into platform_expense_schedules (name, category, amount, treasury, due_day, starts_on, remind_days, request_id, created_by, updated_by)
    values (nm, p_category, p_amount, p_treasury, p_due_day, first, coalesce(p_remind_days, 3), p_request, auth.uid(), auth.uid())
    on conflict (request_id) do nothing
    returning id into id_;
    if id_ is null then   -- the same request again: the schedule it made, never a second one
      select id, created_by into id_, by_ from platform_expense_schedules where request_id = p_request;
      if by_ is distinct from auth.uid() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
    else
      insert into platform_expense_terms (schedule_id, starts_on, amount, treasury, due_day)
      values (id_, first, p_amount, p_treasury, p_due_day);
    end if;
    return id_;
  end if;
  select * into s from platform_expense_schedules where id = p_id for update;
  if s.id is null then raise exception 'المصروف الثابت مش موجود.' using errcode = 'P0001'; end if;
  if (s.amount, s.treasury, s.due_day::int) is distinct from (p_amount, p_treasury, p_due_day) then
    eff := date_trunc('month', today)::date;
    -- this month's own due day, not the latest one: an earlier change may start only next month
    select x.due_day into due_now from platform_expense_terms x where x.schedule_id = p_id
      order by (x.starts_on <= eff) desc, case when x.starts_on <= eff then x.starts_on end desc nulls last, x.starts_on limit 1;
    if platform_expense_due(eff, due_now) < today then eff := (eff + interval '1 month')::date; end if;
    delete from platform_expense_terms where schedule_id = p_id and starts_on >= eff;
    insert into platform_expense_terms (schedule_id, starts_on, amount, treasury, due_day)
    values (p_id, eff, p_amount, p_treasury, p_due_day);
  end if;
  update platform_expense_schedules
  set name = nm, category = p_category, amount = p_amount, treasury = p_treasury, due_day = p_due_day,
      starts_on = first, remind_days = coalesce(p_remind_days, 3), updated_by = auth.uid(), updated_at = now()
  where id = p_id;
  return p_id;
end $$;

/**
 * Stop or resume a fixed monthly expense. Its payments stay as they are. Months that fell due while it was stopped
 * are marked skipped on resuming (the admin can undo that), so they never come back as overdue by themselves.
 */
create or replace function admin_expense_schedule_active(p_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare s platform_expense_schedules; today date := (now() at time zone 'Africa/Cairo')::date; on_ boolean := coalesce(p_active, false);
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into s from platform_expense_schedules where id = p_id for update;
  if s.id is null then raise exception 'المصروف الثابت مش موجود.' using errcode = 'P0001'; end if;
  if s.active = on_ then return; end if;   -- a repeated press never moves the day it was stopped
  if on_ and s.stopped_on is not null then
    insert into platform_expense_skips (schedule_id, period, reason, created_by)
    select s.id, d.period, 'المصروف كان متوقف', auth.uid()
    from (select g::date as period, platform_expense_due(g::date, tm.due_day) as due
          from generate_series(greatest(s.starts_on, date_trunc('month', s.stopped_on)::date), date_trunc('month', today)::date, interval '1 month') g
          cross join lateral (select x.due_day from platform_expense_terms x where x.schedule_id = s.id
            order by (x.starts_on <= g::date) desc, case when x.starts_on <= g::date then x.starts_on end desc nulls last, x.starts_on limit 1) tm) d
    where d.due >= s.stopped_on and d.due < today
      and not exists (select 1 from platform_expenses e where e.schedule_id = s.id and e.period = d.period and e.voided_at is null)
    on conflict (schedule_id, period) do nothing;
  end if;
  update platform_expense_schedules set active = on_, stopped_on = case when on_ then null else today end,
    updated_by = auth.uid(), updated_at = now() where id = p_id;
end $$;

/**
 * Record the payment of one month: one platform_expenses row (posted to the ledger by its trigger), at most one live
 * row per schedule and month. Amount and treasury default to that month's terms. A retry with the same
 * request returns the same row.
 */
create or replace function admin_expense_schedule_pay(p_id uuid, p_period date, p_request uuid, p_amount numeric default null,
                                                      p_treasury text default null, p_day date default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare s platform_expense_schedules; tm platform_expense_terms; m date := date_trunc('month', p_period)::date; id_ uuid; by_ uuid; amt numeric; tr text;
        today date := (now() at time zone 'Africa/Cairo')::date;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_request is null then raise exception 'حاول تاني.' using errcode = 'P0001'; end if;
  select id, created_by into id_, by_ from platform_expenses where request_id = p_request;
  if id_ is not null then
    if by_ is distinct from auth.uid() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
    return id_;
  end if;
  select * into s from platform_expense_schedules where id = p_id for update;   -- one payment at a time per schedule
  if s.id is null then raise exception 'المصروف الثابت مش موجود.' using errcode = 'P0001'; end if;
  if m is null or m < s.starts_on or m > date_trunc('month', today)::date then
    raise exception 'الشهر ده مش من شهور المصروف.' using errcode = 'P0001';
  end if;
  if exists (select 1 from platform_expense_skips where schedule_id = s.id and period = m) then
    raise exception 'الشهر ده متعلّم إنه اتعدّى. شيل التعدية الأول.' using errcode = 'P0001';
  end if;
  if exists (select 1 from platform_expenses where schedule_id = s.id and period = m and voided_at is null) then
    raise exception 'الشهر ده اتدفع قبل كده.' using errcode = 'P0001';
  end if;
  select x.* into tm from platform_expense_terms x where x.schedule_id = s.id
    order by (x.starts_on <= m) desc, case when x.starts_on <= m then x.starts_on end desc nulls last, x.starts_on limit 1;
  amt := coalesce(p_amount, tm.amount);
  if amt <= 0 or amt > 100000000 or amt <> round(amt, 2) then raise exception 'اكتب المبلغ.' using errcode = 'P0001'; end if;
  tr := coalesce(p_treasury, tm.treasury);
  if tr is not null then perform platform_treasury_usable(tr); end if;
  if p_day is not null and (p_day > today or p_day < m - 31) then raise exception 'تاريخ الدفع مش مظبوط.' using errcode = 'P0001'; end if;
  insert into platform_expenses (day, category, amount, note, created_by, request_id, treasury, schedule_id, period)
  values (coalesce(p_day, today), s.category, amt, left(s.name || ' · ' || to_char(m, 'YYYY-MM'), 160), auth.uid(), p_request, tr, s.id, m)
  returning id into id_;
  return id_;
end $$;

/** Mark a month as not paid on purpose (p_skip), or undo that. Never on a paid month. */
create or replace function admin_expense_schedule_skip(p_id uuid, p_period date, p_skip boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', p_period)::date; r text := trim(coalesce(p_reason, '')); s platform_expense_schedules;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into s from platform_expense_schedules where id = p_id for update;
  if s.id is null then raise exception 'المصروف الثابت مش موجود.' using errcode = 'P0001'; end if;
  if not coalesce(p_skip, false) then
    delete from platform_expense_skips where schedule_id = s.id and period = m;
    return;
  end if;
  if m is null or m < s.starts_on or m > (date_trunc('month', now() at time zone 'Africa/Cairo') + interval '1 month')::date then
    raise exception 'الشهر ده مش من شهور المصروف.' using errcode = 'P0001';
  end if;
  if length(r) not between 3 and 160 then raise exception 'اكتب السبب.' using errcode = 'P0001'; end if;
  if exists (select 1 from platform_expenses where schedule_id = s.id and period = m and voided_at is null) then
    raise exception 'الشهر ده اتدفع. الغي الدفعة الأول لو كانت غلط.' using errcode = 'P0001';
  end if;
  insert into platform_expense_skips (schedule_id, period, reason, created_by) values (s.id, m, r, auth.uid())
  on conflict (schedule_id, period) do update set reason = excluded.reason;
end $$;

/**
 * Fixed monthly expenses for the admin: every schedule with its months (the last 12 up to next month), each paid,
 * skipped, overdue, due soon or upcoming; plus paid fixed vs one-off in the period and the active monthly total.
 * Commitments are listed apart from money paid; nothing here is a payment.
 */
create or replace function admin_expense_schedules(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare today date := (now() at time zone 'Africa/Cairo')::date; this_month date := date_trunc('month', (now() at time zone 'Africa/Cairo'))::date;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_to < p_from or p_to - p_from > 800 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return (with months as (
      select s.id as schedule_id, g::date as period, platform_expense_due(g::date, tm.due_day) as due, tm.amount as owed
      from platform_expense_schedules s
      cross join generate_series(greatest(s.starts_on, (this_month - interval '11 months')::date), (this_month + interval '1 month')::date, interval '1 month') g
      cross join lateral (select x.amount, x.due_day from platform_expense_terms x where x.schedule_id = s.id
        order by (x.starts_on <= g::date) desc, case when x.starts_on <= g::date then x.starts_on end desc nulls last, x.starts_on limit 1) tm
    ), occ as (
      select m.*, e.id as expense_id, e.amount as paid_amount, e.day as paid_day, k.reason as skip_reason,
             case when e.id is not null then 'paid'
                  when k.schedule_id is not null then 'skipped'
                  when m.due < today then 'overdue'
                  when m.due <= today + s.remind_days then 'due_soon'
                  else 'upcoming' end as status,
             s.active
      from months m join platform_expense_schedules s on s.id = m.schedule_id
      left join platform_expenses e on e.schedule_id = m.schedule_id and e.period = m.period and e.voided_at is null
      left join platform_expense_skips k on k.schedule_id = m.schedule_id and k.period = m.period
    ), shown as (   -- a stopped schedule owes nothing: only what was paid or skipped
      select * from occ where active or status in ('paid', 'skipped')
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to, 'today', today,
      'monthly_total', (select coalesce(sum(amount), 0) from platform_expense_schedules where active),
      'fixed_paid', (select coalesce(sum(amount), 0) from platform_expenses where voided_at is null and schedule_id is not null and day between p_from and p_to),
      'oneoff_paid', (select coalesce(sum(amount), 0) from platform_expenses where voided_at is null and schedule_id is null and day between p_from and p_to),
      'unpaid', jsonb_build_object(
        'overdue', (select count(*) from shown where status = 'overdue'),
        'overdue_amount', (select coalesce(sum(owed), 0) from shown where status = 'overdue'),
        'due_soon', (select count(*) from shown where status = 'due_soon'),
        'due_soon_amount', (select coalesce(sum(owed), 0) from shown where status = 'due_soon')),
      'schedules', coalesce((select jsonb_agg(jsonb_build_object(
          'id', s.id, 'name', s.name, 'category', s.category, 'amount', s.amount, 'treasury', s.treasury, 'due_day', s.due_day,
          'starts_on', s.starts_on, 'remind_days', s.remind_days, 'active', s.active,
          'months', coalesce((select jsonb_agg(jsonb_build_object('period', o.period, 'due', o.due, 'status', o.status, 'amount', o.owed, 'expense_id', o.expense_id,
                                                                  'paid_amount', o.paid_amount, 'paid_day', o.paid_day, 'skip_reason', o.skip_reason)
                                               order by o.period desc)
                              from shown o where o.schedule_id = s.id), '[]'::jsonb))
        order by s.active desc, s.name) from platform_expense_schedules s), '[]'::jsonb)));
end $$;

do $$
declare f text;
begin
  revoke all on function platform_expenses_guard() from public;
  revoke all on function platform_expense_due(date, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function platform_expenses_guard() from anon, authenticated;
    revoke all on function platform_expense_due(date, int) from anon, authenticated;
  end if;
  foreach f in array array['admin_expense_schedule_save(uuid, text, text, numeric, text, int, date, int, uuid)',
                           'admin_expense_schedule_active(uuid, boolean)',
                           'admin_expense_schedule_pay(uuid, date, uuid, numeric, text, date)',
                           'admin_expense_schedule_skip(uuid, date, boolean, text)',
                           'admin_expense_schedules(date, date)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f);
      execute format('grant execute on function %s to authenticated', f);
    end if;
  end loop;
end $$;
