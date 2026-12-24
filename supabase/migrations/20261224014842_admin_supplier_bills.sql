-- Phase 15 / Admin OS 4.0, A4-06 / F05: supplier bills and partial payments (owner approved 2026-12-24).
-- Cash basis stays: a bill alone is what is owed, never an expense. Each payment is one ordinary platform_expenses row
-- (so the ledger, treasuries, month close and voiding work as before) linked to its bill. What is left is always computed
-- from the live payments, so voiding a payment gives the amount back to the bill.

create table platform_supplier_bills (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references platform_suppliers (id),
  ref text not null default '' check (length(ref) <= 60),
  category text not null check (category in ('hosting', 'messaging', 'ads', 'domain', 'tools', 'salaries', 'other')),
  amount numeric(12, 2) not null check (amount > 0 and amount <= 100000000),
  due_on date not null,
  note text not null default '' check (length(note) <= 160),
  request_id uuid not null unique,
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references profiles (id),
  void_reason text check (void_reason is null or length(void_reason) between 3 and 160),
  check ((voided_at is null) = (void_reason is null))
);
-- the supplier's own bill number is entered once
create unique index platform_supplier_bills_ref on platform_supplier_bills (supplier_id, lower(ref)) where ref <> '' and voided_at is null;
alter table platform_supplier_bills enable row level security;
revoke all on platform_supplier_bills from public, anon, authenticated;

create table platform_bill_payments (
  expense_id uuid primary key references platform_expenses (id),
  bill_id uuid not null references platform_supplier_bills (id)
);
create index platform_bill_payments_bill on platform_bill_payments (bill_id);
alter table platform_bill_payments enable row level security;
revoke all on platform_bill_payments from public, anon, authenticated;

create trigger platform_audit after insert or update or delete on platform_supplier_bills
  for each row execute function platform_audit_row('always', 'id');
create trigger platform_audit after insert or update or delete on platform_bill_payments
  for each row execute function platform_audit_row('always', 'expense_id');

/** Internal: what was paid on a bill. Voided payments never count. */
create function platform_bill_paid(p_bill uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(e.amount), 0) from platform_bill_payments x join platform_expenses e on e.id = x.expense_id
  where x.bill_id = p_bill and e.voided_at is null
$$;

/** Record a bill a supplier sent. It moves no money. The same request twice returns the same bill. */
create function admin_supplier_bill_add(p_supplier uuid, p_amount numeric, p_category text, p_due date, p_request uuid,
                                        p_ref text default '', p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid; by_ uuid; rf text := trim(coalesce(p_ref, '')); nt text := trim(coalesce(p_note, ''));
        today date := (now() at time zone 'Africa/Cairo')::date;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_request is null then raise exception 'حاول تاني.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 or p_amount <> round(p_amount, 2) then
    raise exception 'اكتب المبلغ.' using errcode = 'P0001';
  end if;
  if p_category is null or p_category not in ('hosting', 'messaging', 'ads', 'domain', 'tools', 'salaries', 'other') then
    raise exception 'اختار النوع.' using errcode = 'P0001';
  end if;
  if p_due is null or p_due not between today - 1830 and today + 1830 then raise exception 'ميعاد الاستحقاق مش مظبوط.' using errcode = 'P0001'; end if;
  if length(rf) > 60 or length(nt) > 160 then raise exception 'الكلام طويل. اختصره شوية.' using errcode = 'P0001'; end if;
  select id, created_by into id_, by_ from platform_supplier_bills where request_id = p_request;
  if id_ is null then
    if not exists (select 1 from platform_suppliers where id = p_supplier and active) then
      raise exception 'المورد ده مش موجود أو متوقف.' using errcode = 'P0001';
    end if;
    begin
      insert into platform_supplier_bills (supplier_id, ref, category, amount, due_on, note, request_id, created_by)
      values (p_supplier, rf, p_category, p_amount, p_due, nt, p_request, auth.uid())
      on conflict (request_id) do nothing returning id into id_;
    exception when unique_violation then
      raise exception 'الفاتورة دي متسجلة قبل كده للمورد ده.' using errcode = 'P0001';
    end;
    if id_ is not null then return id_; end if;
    select id, created_by into id_, by_ from platform_supplier_bills where request_id = p_request;   -- the same request, at the same moment
  end if;
  if by_ is distinct from auth.uid() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return id_;
end $$;

/** Pay all or part of a bill today: one ordinary expense, never more than what is left. A stopped supplier can still be paid. */
create function admin_supplier_bill_pay(p_id uuid, p_amount numeric, p_request uuid, p_treasury text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare b platform_supplier_bills; id_ uuid; by_ uuid; bill_ uuid; left_ numeric;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_request is null then raise exception 'حاول تاني.' using errcode = 'P0001'; end if;
  select * into b from platform_supplier_bills where id = p_id for update;   -- one payment at a time per bill
  if b.id is null then raise exception 'الفاتورة مش موجودة.' using errcode = 'P0001'; end if;
  select e.id, e.created_by, x.bill_id into id_, by_, bill_ from platform_expenses e
    left join platform_bill_payments x on x.expense_id = e.id where e.request_id = p_request;
  if id_ is not null then
    if by_ is distinct from auth.uid() or bill_ is distinct from b.id then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
    return id_;
  end if;
  if b.voided_at is not null then raise exception 'الفاتورة دي ملغية.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'اكتب المبلغ.' using errcode = 'P0001'; end if;
  left_ := b.amount - platform_bill_paid(b.id);
  if left_ <= 0 then raise exception 'الفاتورة دي مدفوعة بالكامل.' using errcode = 'P0001'; end if;
  if p_amount > left_ then raise exception 'المبلغ أكبر من الباقي في الفاتورة.' using errcode = 'P0001'; end if;
  if p_treasury is not null then perform platform_treasury_usable(p_treasury); end if;
  insert into platform_expenses (day, category, amount, note, created_by, request_id, treasury)
  select (now() at time zone 'Africa/Cairo')::date, b.category, p_amount,
         left(concat_ws(' · ', s.name, nullif(b.ref, ''), nullif(b.note, '')), 160), auth.uid(), p_request, p_treasury
  from platform_suppliers s where s.id = b.supplier_id
  returning id into id_;
  insert into platform_expense_suppliers (expense_id, supplier_id, set_by) values (id_, b.supplier_id, auth.uid());
  insert into platform_bill_payments (expense_id, bill_id) values (id_, b.id);
  return id_;
end $$;

/** Cancel a bill entered by mistake, with a reason. One with live payments is refused: void those expenses first. */
create function admin_supplier_bill_void(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare b platform_supplier_bills; r text := trim(coalesce(p_reason, ''));
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if length(r) not between 3 and 160 then raise exception 'اكتب سبب الإلغاء.' using errcode = 'P0001'; end if;
  select * into b from platform_supplier_bills where id = p_id for update;
  if b.id is null then raise exception 'الفاتورة مش موجودة.' using errcode = 'P0001'; end if;
  if b.voided_at is not null then raise exception 'الفاتورة دي ملغية.' using errcode = 'P0001'; end if;
  if platform_bill_paid(b.id) > 0 then raise exception 'الفاتورة عليها دفعات. الغي الدفعات من المصاريف الأول.' using errcode = 'P0001'; end if;
  update platform_supplier_bills set voided_at = now(), voided_by = auth.uid(), void_reason = r where id = b.id;
end $$;

/** What is owed now, per supplier and in all; every unpaid bill by due date, then the latest 50 paid or cancelled ones. */
create function admin_supplier_bills() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare today date := (now() at time zone 'Africa/Cairo')::date;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return (with b as (
      select x.*, s.name as supplier, platform_bill_paid(x.id) as paid
      from platform_supplier_bills x join platform_suppliers s on s.id = x.supplier_id
    ), st as (
      select b.*, b.amount - b.paid as left_, b.voided_at is null and b.paid < b.amount as owed from b
    ), shown as (
      select * from st where owed
      union all
      (select * from st where not owed order by created_at desc limit 50)
    )
    select jsonb_build_object(
      'owed', (select coalesce(sum(left_), 0) from st where owed),
      'overdue', (select coalesce(sum(left_), 0) from st where owed and due_on < today),
      'overdue_count', (select count(*) from st where owed and due_on < today),
      'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', supplier_id, 'name', supplier, 'owed', o, 'overdue', d) order by o desc)
        from (select supplier_id, supplier, sum(left_) o, coalesce(sum(left_) filter (where due_on < today), 0) d from st where owed group by 1, 2) g), '[]'::jsonb),
      'bills', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'supplier', supplier, 'ref', ref, 'category', category, 'note', note,
          'amount', amount, 'paid', paid, 'left', left_, 'due', due_on, 'void_reason', void_reason,
          'status', case when voided_at is not null then 'void' when not owed then 'paid' when due_on < today then 'overdue' else 'open' end,
          'payments', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'day', e.day, 'amount', e.amount) order by e.day, e.created_at)
            from platform_bill_payments p join platform_expenses e on e.id = p.expense_id where p.bill_id = shown.id and e.voided_at is null), '[]'::jsonb))
        order by owed desc, case when owed then due_on end, created_at desc) from shown), '[]'::jsonb)));
end $$;

-- live version: 20261216150000_admin_suppliers.sql; a bill's payment stays with the bill's supplier
create or replace function admin_expense_supplier_set(p_expense uuid, p_supplier uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e platform_expenses; cur uuid;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into e from platform_expenses where id = p_expense for update;
  if e.id is null then raise exception 'المصروف مش موجود.' using errcode = 'P0001'; end if;
  if e.voided_at is not null then raise exception 'المصروف ده ملغي ومبيتعدلش.' using errcode = 'P0001'; end if;
  select supplier_id into cur from platform_expense_suppliers where expense_id = e.id;
  if cur is not distinct from p_supplier then return; end if;
  if exists (select 1 from platform_bill_payments where expense_id = e.id) then
    raise exception 'المصروف ده دفعة من فاتورة مورد، والمورد مبيتغيرش.' using errcode = 'P0001';
  end if;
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

do $$
declare f text;
begin
  revoke all on function platform_bill_paid(uuid) from public, anon, authenticated;
  foreach f in array array['admin_supplier_bill_add(uuid, numeric, text, date, uuid, text, text)', 'admin_supplier_bill_pay(uuid, numeric, uuid, text)',
                           'admin_supplier_bill_void(uuid, text)', 'admin_supplier_bills()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
