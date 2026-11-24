-- احلقلي's own books for the admin panel: plan revenue (paid invoices) by month, plan and payment method,
-- MRR, shops by state, discounts given, unpaid / overdue invoices; platform expenses (hosting, WhatsApp, ads...)
-- and a simple profit & loss. Admin only. Expenses are voided, never deleted.

create table if not exists platform_expenses (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  category text not null check (category in ('hosting', 'messaging', 'ads', 'domain', 'tools', 'salaries', 'other')),
  amount numeric(12, 2) not null check (amount > 0 and amount <= 100000000),
  note text not null default '' check (length(note) <= 160),
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references profiles (id)
);
create index if not exists platform_expenses_day on platform_expenses (day desc);
alter table platform_expenses enable row level security;

create or replace function platform_expenses_no_delete() returns trigger language plpgsql as $$
begin
  raise exception 'المصاريف مبتتمسحش. تقدر تلغيها.' using errcode = 'P0001';
end $$;
drop trigger if exists platform_expenses_no_delete on platform_expenses;
create trigger platform_expenses_no_delete before delete on platform_expenses for each row execute function platform_expenses_no_delete();

create or replace function admin_expense_add(p_category text, p_amount numeric, p_note text default '', p_day date default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_category not in ('hosting', 'messaging', 'ads', 'domain', 'tools', 'salaries', 'other') then raise exception 'اختار النوع.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then raise exception 'اكتب المبلغ.' using errcode = 'P0001'; end if;
  insert into platform_expenses (day, category, amount, note, created_by)
  values (coalesce(p_day, (now() at time zone 'Africa/Cairo')::date), p_category, round(p_amount, 2), left(trim(coalesce(p_note, '')), 160), auth.uid())
  returning id into id_;
  return id_;
end $$;

create or replace function admin_expense_void(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  update platform_expenses set voided_at = now(), voided_by = auth.uid() where id = p_id and voided_at is null;
end $$;

/**
 * The platform's books between two Cairo days. Revenue = paid plan invoices (by the day they were settled).
 * MRR = what the shops paying now bring each month (yearly plans counted as a twelfth).
 */
create or replace function admin_books(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz := (p_from::timestamp at time zone 'Africa/Cairo'); t1 timestamptz := ((p_to + 1)::timestamp at time zone 'Africa/Cairo');
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_to < p_from or p_to - p_from > 800 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return (with paid as (
      select i.*, pl.name as plan_name from invoices i join plans pl on pl.key = i.plan
      where i.status = 'paid' and coalesce(i.settled_at, i.created_at) >= t0 and coalesce(i.settled_at, i.created_at) < t1
    ), exp as (
      select * from platform_expenses where voided_at is null and day between p_from and p_to
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'revenue_egp', (select coalesce(sum(egp), 0) from paid),
      'revenue_usd', (select coalesce(sum(usd), 0) from paid),
      'invoices', (select count(*) from paid),
      'discounts_egp', (select coalesce(sum(greatest(coalesce(usd_full, usd) - usd, 0) * egp_per_usd), 0)::int from paid),
      'by_month', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'egp', e, 'usd', u, 'n', n) order by m) from (
          select to_char(coalesce(settled_at, created_at) at time zone 'Africa/Cairo', 'YYYY-MM') m, sum(egp) e, sum(usd) u, count(*) n from paid group by 1) x), '[]'::jsonb),
      'by_plan', coalesce((select jsonb_agg(jsonb_build_object('plan', plan_name, 'egp', e, 'n', n) order by e desc) from (
          select plan_name, sum(egp) e, count(*) n from paid group by 1) x), '[]'::jsonb),
      'by_method', coalesce((select jsonb_agg(jsonb_build_object('method', provider, 'egp', e, 'n', n) order by e desc) from (
          select provider, sum(egp) e, count(*) n from paid group by 1) x), '[]'::jsonb),
      'mrr_egp', (select coalesce(sum(case when su.cycle = 'year' then (plan_quote(su.plan, 'month')->>'egp')::numeric * 10 / 12
                                            else (plan_quote(su.plan, 'month')->>'egp')::numeric end), 0)::int
                  from subscriptions su join shops s on s.id = su.shop_id join plans pl on pl.key = su.plan and pl.active
                  where s.deleted_at is null and sub_state(s.id) = 'active'),
      'shops', (select jsonb_object_agg(st, n) from (select sub_state(s.id) st, count(*) n from shops s where s.deleted_at is null group by 1) x),
      'unpaid', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'shop', s.name, 'plan', pl.name, 'egp', i.egp, 'created_at', i.created_at,
                                                              'submitted', i.submitted_at is not null, 'days', (now()::date - i.created_at::date)) order by i.created_at)
                          from invoices i join shops s on s.id = i.shop_id join plans pl on pl.key = i.plan
                          where i.status = 'pending' and s.deleted_at is null), '[]'::jsonb),
      'overdue', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'shop', s.name, 'state', sub_state(s.id), 'plan', pl.name,
                                                               'until', coalesce(su.period_end, su.trial_ends_at)) order by coalesce(su.period_end, su.trial_ends_at))
                           from shops s join subscriptions su on su.shop_id = s.id join plans pl on pl.key = su.plan
                           where s.deleted_at is null and sub_state(s.id) in ('grace', 'ended')), '[]'::jsonb),
      'expenses', (select coalesce(sum(amount), 0) from exp),
      'expenses_by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'amount', a) order by a desc) from (
          select category, sum(amount) a from exp group by 1) x), '[]'::jsonb),
      'expense_list', coalesce((select jsonb_agg(to_jsonb(e) order by e.day desc, e.created_at desc) from (
          select * from platform_expenses where day between p_from and p_to order by day desc limit 300) e), '[]'::jsonb),
      'profit_egp', (select coalesce(sum(egp), 0) from paid) - (select coalesce(sum(amount), 0) from exp)));
end $$;

do $$
begin
  execute 'revoke all on function platform_expenses_no_delete() from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function platform_expenses_no_delete() from anon, authenticated'; end if;
end $$;
