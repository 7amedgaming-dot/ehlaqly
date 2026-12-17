-- Phase 15 / Admin OS 4.0, F07: the super admin closes a month of احلقلي's own books (docs/ADMIN_LEDGER_DESIGN.md).
-- Months close in order, one at a time, only after they end. Everything up to the last closed month is shut:
-- no ledger entry gets a day inside it, and an expense dated inside it cannot be voided (that would change its report).
-- A correction of a manual entry is still a reversal dated today. Reopening takes the last closed month only, with a reason.

create table platform_period_closes (
  id uuid primary key default gen_random_uuid(),
  month date not null check (month = date_trunc('month', month)::date),
  note text not null default '' check (length(note) <= 200),
  totals jsonb not null,   -- what the month was when it closed
  closed_by uuid references profiles (id),
  closed_at timestamptz not null default now(),
  reopened_by uuid references profiles (id),
  reopened_at timestamptz,
  reopen_reason text check (reopen_reason is null or length(reopen_reason) between 3 and 200),
  check ((reopened_at is null) = (reopen_reason is null))
);
create unique index platform_period_closes_live on platform_period_closes (month) where reopened_at is null;
alter table platform_period_closes enable row level security;
revoke all on platform_period_closes from public, anon, authenticated;
create trigger platform_audit after insert or update or delete on platform_period_closes
  for each row execute function platform_audit_row('always', 'id');

/** Internal: the last closed day, or null when nothing is closed. */
create function platform_period_until() returns date
language sql stable security definer set search_path = public as $$
  select (max(month) + interval '1 month' - interval '1 day')::date from platform_period_closes where reopened_at is null
$$;

/** Internal: refuses a day inside a closed month. The shared lock makes a close wait for money being written, and the other way round. */
create function platform_period_open(p_day date) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock_shared(hashtext('platform_period'));
  if p_day <= platform_period_until() then
    raise exception 'الشهر ده مقفول في حسابات احلقلي. المدير العام بس يقدر يفتحه.' using errcode = 'P0001', hint = 'period_closed';
  end if;
end $$;

create function platform_journal_period() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform platform_period_open(new.day);
  return new;
end $$;
create trigger platform_journal_period before insert on platform_journal
  for each row execute function platform_journal_period();

-- live version: 20261215214947_fixed_monthly_expenses.sql; an expense dated in a closed month cannot be voided
create or replace function platform_expenses_guard() returns trigger language plpgsql as $$
begin
  if old.voided_at is not null then raise exception 'المصروف ده ملغي ومبيتعدلش.' using errcode = 'P0001'; end if;
  if (new.day, new.category, new.amount, new.note, new.created_by, new.created_at, new.request_id, new.treasury, new.schedule_id, new.period)
     is distinct from (old.day, old.category, old.amount, old.note, old.created_by, old.created_at, old.request_id, old.treasury, old.schedule_id, old.period)
     or new.voided_at is null or new.voided_by is null or new.void_reason is null then
    raise exception 'المصروف مبيتعدلش. تقدر تلغيه بسبب.' using errcode = 'P0001';
  end if;
  perform platform_period_open(old.day);
  return new;
end $$;

/** Internal: a month's totals from the ledger, in pounds, and every treasury's balance at its end. */
create function platform_period_totals(p_month date) returns jsonb
language sql stable security definer set search_path = public as $$
  with l as (
    select x.account, x.amount from platform_journal_lines x join platform_journal j on j.id = x.journal_id
    where j.day >= p_month and j.day < p_month + interval '1 month'
  ), s as (
    select coalesce(-sum(amount) filter (where account like 'revenue:%' and account not like 'revenue:other:%'), 0) / 100.0 as revenue,
           coalesce(-sum(amount) filter (where account like 'revenue:other:%'), 0) / 100.0 as other,
           coalesce(sum(amount) filter (where account = 'contra_revenue:refunds'), 0) / 100.0 as refunds,
           coalesce(sum(amount) filter (where account like 'expense:%'), 0) / 100.0 as expenses,
           coalesce(sum(amount) filter (where account = 'fee'), 0) / 100.0 as fees
    from l
  )
  select jsonb_build_object('revenue', revenue, 'other', other, 'refunds', refunds, 'expenses', expenses, 'fees', fees,
    'result', revenue + other - refunds - expenses - fees,
    'treasuries', coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'name', t.name, 'kind', t.kind, 'balance', b.amount / 100.0) order by t.created_at)
      from platform_treasuries t cross join lateral (
        select coalesce(sum(x.amount), 0) as amount from platform_journal_lines x join platform_journal j on j.id = x.journal_id
        where x.treasury_id = t.id and j.day < p_month + interval '1 month') b
      where b.amount <> 0), '[]'::jsonb))
  from s
$$;

/** Books admins read where the books stand: the last closed day, the month to close next with what is still open in it, and past closes. */
create function admin_period_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare shut date; m date; last_ date; nxt jsonb; open_ jsonb;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  shut := platform_period_until();
  m := coalesce(shut + 1, (select date_trunc('month', min(day))::date from platform_journal));
  if m < date_trunc('month', now() at time zone 'Africa/Cairo')::date then
    last_ := (m + interval '1 month' - interval '1 day')::date;
    open_ := jsonb_build_object(
      'transfers', (select count(*) from invoices where status = 'pending' and (submitted_at at time zone 'Africa/Cairo')::date <= last_),
      'fixed_due', (select count(*) from jsonb_array_elements(admin_expense_schedules(m, last_) -> 'schedules') s
                    cross join jsonb_array_elements(s -> 'months') x where x ->> 'status' = 'overdue' and (x ->> 'period')::date <= m),
      'no_receipt', (select count(*) from platform_expenses e where e.voided_at is null and e.day between m and last_
                     and not exists (select 1 from platform_expense_receipts r where r.expense_id = e.id and r.replaced_at is null)),
      'unassigned', (select count(*) from jsonb_array_elements(platform_period_totals(m) -> 'treasuries') t where t ->> 'kind' = 'unassigned'),
      'negative', (select count(*) from jsonb_array_elements(platform_period_totals(m) -> 'treasuries') t
                   where t ->> 'kind' <> 'unassigned' and (t ->> 'balance')::numeric < 0));
    nxt := jsonb_build_object('month', m, 'totals', platform_period_totals(m), 'open', open_,
                              'needs_note', (select bool_or(value::int > 0) from jsonb_each_text(open_)));
  end if;
  return jsonb_build_object('closed_until', shut, 'super', platform_role(auth.uid()) = 'super_admin', 'next', nxt,
    'closes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'month', c.month, 'note', c.note, 'totals', c.totals, 'closed_at', c.closed_at,
                                                            'reopened_at', c.reopened_at, 'reopen_reason', c.reopen_reason) order by c.closed_at desc)
                        from (select * from platform_period_closes order by closed_at desc limit 24) c), '[]'::jsonb));
end $$;

/** Super admin only: close the next month in order. Anything still open in it needs a note saying why it closes anyway. */
create function admin_period_close(p_month date, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare nt text := trim(coalesce(p_note, '')); s jsonb;
begin
  if not platform_can('books') or platform_role(auth.uid()) is distinct from 'super_admin' then
    raise exception 'قفل الشهر للمدير العام بس.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  perform pg_advisory_xact_lock(hashtext('platform_period'));
  -- a retry after a lost reply: the month is already closed
  if exists (select 1 from platform_period_closes where month = p_month and reopened_at is null) then return; end if;
  s := admin_period_status() -> 'next';
  if s ->> 'month' is null or (s ->> 'month')::date is distinct from p_month then
    raise exception 'الشهور بتتقفل بالترتيب، وبعد ما الشهر يخلص.' using errcode = 'P0001';
  end if;
  if length(nt) > 200 or ((s ->> 'needs_note')::boolean and length(nt) < 3) then
    raise exception 'في الشهر ده حاجات لسه مفتوحة. اكتب ملاحظة قبل ما تقفله.' using errcode = 'P0001';
  end if;
  insert into platform_period_closes (month, note, totals, closed_by) values (p_month, nt, s -> 'totals', auth.uid());
end $$;

/** Super admin only: reopen the last closed month, with a reason. The close stays in the history. */
create function admin_period_reopen(p_month date, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r text := trim(coalesce(p_reason, ''));
begin
  if not platform_can('books') or platform_role(auth.uid()) is distinct from 'super_admin' then
    raise exception 'فتح الشهر للمدير العام بس.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  if length(r) not between 3 and 200 then raise exception 'اكتب السبب.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('platform_period'));
  if p_month is distinct from (select max(month) from platform_period_closes where reopened_at is null) then
    raise exception 'تقدر تفتح آخر شهر مقفول بس.' using errcode = 'P0001';
  end if;
  update platform_period_closes set reopened_at = now(), reopened_by = auth.uid(), reopen_reason = r where month = p_month and reopened_at is null;
end $$;

do $$
declare f text;
begin
  foreach f in array array['platform_period_until()', 'platform_period_open(date)', 'platform_journal_period()', 'platform_period_totals(date)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['admin_period_status()', 'admin_period_close(date, text)', 'admin_period_reopen(date, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
