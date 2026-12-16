-- Phase 15 / Admin OS 4.0, A4-06 / F05: the platform's own suppliers, and who each expense was paid to.
-- Cash basis only: what was paid, not what is owed. Supplier invoices and partial settlements need their own approval.
-- The link lives beside the expense, so the expense row and its ledger entry stay write-once.

create table platform_suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 80),
  contact text not null default '' check (length(contact) <= 160),
  terms text not null default '' check (length(terms) <= 500),
  active boolean not null default true,
  request_id uuid unique,
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  updated_by uuid references profiles (id),
  updated_at timestamptz not null default now()
);
create unique index platform_suppliers_name on platform_suppliers (lower(name));
alter table platform_suppliers enable row level security;
revoke all on platform_suppliers from public, anon, authenticated;

create table platform_expense_suppliers (
  expense_id uuid primary key references platform_expenses (id),
  supplier_id uuid not null references platform_suppliers (id),
  set_by uuid references profiles (id),
  set_at timestamptz not null default now()
);
create index platform_expense_suppliers_supplier on platform_expense_suppliers (supplier_id);
alter table platform_expense_suppliers enable row level security;
revoke all on platform_expense_suppliers from public, anon, authenticated;

create trigger platform_audit after insert or update or delete on platform_suppliers
  for each row execute function platform_audit_row('always', 'id');
create trigger platform_audit after insert or update or delete on platform_expense_suppliers
  for each row execute function platform_audit_row('always', 'expense_id');

/** Add (p_id null) or change a supplier. A retry with the same request returns the same supplier. */
create function admin_supplier_save(p_id uuid, p_name text, p_contact text default '', p_terms text default '', p_request uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare nm text := trim(coalesce(p_name, '')); ct text := trim(coalesce(p_contact, '')); tm text := trim(coalesce(p_terms, '')); id_ uuid; by_ uuid;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if length(nm) not between 2 and 80 then raise exception 'اكتب اسم المورد.' using errcode = 'P0001'; end if;
  if length(ct) > 160 or length(tm) > 500 then raise exception 'الكلام طويل. اختصره شوية.' using errcode = 'P0001'; end if;
  if p_id is null and p_request is not null then
    select id, created_by into id_, by_ from platform_suppliers where request_id = p_request;
    if id_ is not null then
      if by_ is distinct from auth.uid() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
      return id_;
    end if;
  end if;
  begin
    if p_id is null then
      insert into platform_suppliers (name, contact, terms, request_id, created_by, updated_by)
      values (nm, ct, tm, p_request, auth.uid(), auth.uid()) returning id into id_;
    else
      update platform_suppliers set name = nm, contact = ct, terms = tm, updated_by = auth.uid(), updated_at = now()
      where id = p_id returning id into id_;
      if id_ is null then raise exception 'المورد مش موجود.' using errcode = 'P0001'; end if;
    end if;
  exception when unique_violation then
    raise exception 'فيه مورد بنفس الاسم.' using errcode = 'P0001';
  end;
  return id_;
end $$;

/** Stop or resume a supplier. A stopped one keeps its history and takes no new expenses. */
create function admin_supplier_active(p_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  update platform_suppliers set active = coalesce(p_active, false), updated_by = auth.uid(), updated_at = now() where id = p_id;
  if not found then raise exception 'المورد مش موجود.' using errcode = 'P0001'; end if;
end $$;

/** Say who an expense was paid to, change it, or clear it (p_supplier null). The money never changes. */
create function admin_expense_supplier_set(p_expense uuid, p_supplier uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e platform_expenses; cur uuid;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into e from platform_expenses where id = p_expense for update;
  if e.id is null then raise exception 'المصروف مش موجود.' using errcode = 'P0001'; end if;
  if e.voided_at is not null then raise exception 'المصروف ده ملغي ومبيتعدلش.' using errcode = 'P0001'; end if;
  select supplier_id into cur from platform_expense_suppliers where expense_id = e.id;
  if cur is not distinct from p_supplier then return; end if;
  if p_supplier is null then
    delete from platform_expense_suppliers where expense_id = e.id;
    return;
  end if;
  if not exists (select 1 from platform_suppliers where id = p_supplier and active) then
    raise exception 'المورد ده مش موجود أو متوقف.' using errcode = 'P0001';
  end if;
  insert into platform_expense_suppliers (expense_id, supplier_id, set_by) values (e.id, p_supplier, auth.uid())
  on conflict (expense_id) do update set supplier_id = excluded.supplier_id, set_by = excluded.set_by, set_at = now();
end $$;

/** Every supplier with what was paid to it: in the period, in all, and its latest payments. Voided expenses never count. */
create function admin_suppliers(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return (with pay as (
      select x.supplier_id, e.id, e.day, e.amount, e.note, e.created_at
      from platform_expense_suppliers x join platform_expenses e on e.id = x.expense_id where e.voided_at is null
    )
    select jsonb_build_object('suppliers', coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'contact', s.contact, 'terms', s.terms, 'active', s.active,
        'paid', (select coalesce(sum(amount), 0) from pay where supplier_id = s.id and day between p_from and p_to),
        'payments', (select count(*) from pay where supplier_id = s.id and day between p_from and p_to),
        'paid_total', (select coalesce(sum(amount), 0) from pay where supplier_id = s.id),
        'recent', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'day', r.day, 'amount', r.amount, 'note', r.note) order by r.day desc, r.created_at desc)
                            from (select * from pay where supplier_id = s.id order by day desc, created_at desc limit 12) r), '[]'::jsonb))
      order by s.active desc, lower(s.name)), '[]'::jsonb))
    from platform_suppliers s);
end $$;

-- One more argument, so the old signature goes: two versions would make a call without it ambiguous.
drop function admin_expense_add(text, numeric, text, date, uuid, text);

-- live version: 20261215050134_platform_treasuries_ui.sql; optionally says who it was paid to; a retry leaves the first answer as it is
create or replace function admin_expense_add(p_category text, p_amount numeric, p_note text default '', p_day date default null,
                                             p_request uuid default null, p_treasury text default null, p_supplier uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid; by_ uuid;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_category not in ('hosting', 'messaging', 'ads', 'domain', 'tools', 'salaries', 'other') then raise exception 'اختار النوع.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 or p_amount <> round(p_amount, 2) then
    raise exception 'اكتب المبلغ.' using errcode = 'P0001';
  end if;
  if p_treasury is not null then perform platform_treasury_usable(p_treasury); end if;
  insert into platform_expenses (day, category, amount, note, created_by, request_id, treasury)
  values (coalesce(p_day, (now() at time zone 'Africa/Cairo')::date), p_category, p_amount, left(trim(coalesce(p_note, '')), 160), auth.uid(), p_request, p_treasury)
  on conflict (request_id) where request_id is not null do nothing
  returning id into id_;
  if id_ is null then   -- the same request was saved before: hand back that row, never a second expense
    select id, created_by into id_, by_ from platform_expenses where request_id = p_request;
    if by_ is distinct from auth.uid() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  elsif p_supplier is not null then
    perform admin_expense_supplier_set(id_, p_supplier);
  end if;
  return id_;
end $$;

-- live version: 20261215214947_fixed_monthly_expenses.sql; a new month goes to the supplier of the schedule's last linked payment, unless it was stopped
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
  insert into platform_expense_suppliers (expense_id, supplier_id, set_by)
  select id_, l.supplier_id, auth.uid()
  from (select x.supplier_id from platform_expenses e join platform_expense_suppliers x on x.expense_id = e.id
        where e.schedule_id = s.id order by e.period desc, e.created_at desc limit 1) l
  join platform_suppliers p on p.id = l.supplier_id and p.active;
  return id_;
end $$;

-- live version: 20261216140000_admin_expense_receipts.sql; each expense says who it was paid to
create or replace function admin_books(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz := (p_from::timestamp at time zone 'Africa/Cairo'); t1 timestamptz := ((p_to + 1)::timestamp at time zone 'Africa/Cairo');
        -- the period just before, the same number of days, for «compared with before»
        days int := p_to - p_from + 1;
        p0 timestamptz := ((p_from - (p_to - p_from + 1))::timestamp at time zone 'Africa/Cairo');
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_to < p_from or p_to - p_from > 800 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return (with paid as (
      select i.*, pl.name as plan_name from invoices i join plans pl on pl.key = i.plan
      where i.status = 'paid' and coalesce(i.settled_at, i.created_at) >= t0 and coalesce(i.settled_at, i.created_at) < t1
    ), exp as (
      select * from platform_expenses where voided_at is null and day between p_from and p_to
    ), refunds as (
      select r.* from plan_refunds r where r.created_at >= t0 and r.created_at < t1
    ), led as (   -- written by hand in the ledger: other income and transfer fees (a reversal takes them back)
      select coalesce(-sum(l.amount) filter (where l.account like 'revenue:other:%'), 0) / 100.0 as other,
             coalesce(sum(l.amount) filter (where l.account = 'fee'), 0) / 100.0 as fees
      from platform_journal_lines l join platform_journal j on j.id = l.journal_id where j.day between p_from and p_to
    ), led0 as (
      select coalesce(-sum(l.amount) filter (where l.account like 'revenue:other:%'), 0) / 100.0 as other,
             coalesce(sum(l.amount) filter (where l.account = 'fee'), 0) / 100.0 as fees
      from platform_journal_lines l join platform_journal j on j.id = l.journal_id where j.day between p_from - days and p_from - 1
    ), mrr as (
      select coalesce(sum(case when su.cycle = 'year' then (plan_quote(su.plan, 'month')->>'egp')::numeric * 10 / 12
                               else (plan_quote(su.plan, 'month')->>'egp')::numeric end), 0)::int as egp
      from subscriptions su join shops s on s.id = su.shop_id join plans pl on pl.key = su.plan and pl.active
      where s.deleted_at is null and sub_state(s.id) = 'active'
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
      'mrr_egp', (select egp from mrr),
      'arr_egp', (select egp * 12 from mrr),
      'refunds_egp', (select coalesce(sum(egp), 0) from refunds),
      'net_revenue_egp', (select coalesce(sum(egp), 0) from paid) - (select coalesce(sum(egp), 0) from refunds),
      'other_revenue_egp', (select other from led),
      'fees_egp', (select fees from led),
      'branches_egp', (select coalesce(sum(egp), 0) from paid where kind = 'branches'),
      -- not money in hand: paying shops whose period ends in the next 30 days, at today's price for their cycle
      'renewals_30d', (select jsonb_build_object('shops', count(*), 'egp', coalesce(sum((plan_quote(su.plan, su.cycle)->>'egp')::int), 0))
                  from subscriptions su join shops s on s.id = su.shop_id join plans pl on pl.key = su.plan and pl.active
                  where s.deleted_at is null and sub_state(s.id) = 'active'
                    and su.period_end >= now() and su.period_end < now() + interval '30 days'),
      'previous', jsonb_build_object('from', p_from - days, 'to', p_from - 1,
        'revenue_egp', (select coalesce(sum(egp), 0) from invoices where status = 'paid'
                          and coalesce(settled_at, created_at) >= p0 and coalesce(settled_at, created_at) < t0),
        'refunds_egp', (select coalesce(sum(egp), 0) from plan_refunds where created_at >= p0 and created_at < t0),
        'expenses', (select coalesce(sum(amount), 0) from platform_expenses where voided_at is null and day between p_from - days and p_from - 1),
        'other_revenue_egp', (select other from led0), 'fees_egp', (select fees from led0)),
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
      'expense_list', coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object('supplier_id', (select x.supplier_id from platform_expense_suppliers x where x.expense_id = e.id), 'has_receipt', exists (
          select 1 from platform_expense_receipts r where r.expense_id = e.id and r.replaced_at is null)) order by e.day desc, e.created_at desc) from (
          select * from platform_expenses where day between p_from and p_to order by day desc limit 300) e), '[]'::jsonb),
      -- profit = what was collected plus other income, less money sent back, the platform's own expenses and transfer fees
      'profit_egp', (select coalesce(sum(egp), 0) from paid) - (select coalesce(sum(egp), 0) from refunds)
                    - (select coalesce(sum(amount), 0) from exp) + (select other - fees from led)));
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_supplier_save(uuid, text, text, text, uuid)', 'admin_supplier_active(uuid, boolean)',
                           'admin_expense_supplier_set(uuid, uuid)', 'admin_suppliers(date, date)',
                           'admin_expense_add(text, numeric, text, date, uuid, text, uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
