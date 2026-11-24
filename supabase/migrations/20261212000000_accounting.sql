-- الحسابات (mini-ERP), included with the plan:
--   money accounts (cash drawer, Vodafone Cash, InstaPay, bank, custom) and a light double-entry ledger:
--     every sale, expense, transfer, supplier payment and staff payout is one row from → to an account;
--   daily shift open / close with the cash count; expense categories and recurring expenses;
--   staff pay (salary, commission per service, advances, deductions, payouts) — owner only;
--   suppliers and purchases (stock in, amount owed, payments);
--   reports (P&L, cash flow per account, top customers) and per-shop settings.
-- Receipts stay the source of sales. Money is numeric(12,2). Rows are voided, never deleted; each has who/when.
-- Tiers: start keeps the simple income/expenses (shop_report, shop_expense_*); pro gets all of this;
-- chain also gets consolidated reports for all its shops and the full settings. Enforced in every RPC.
-- Tables have RLS on and no policies: the browser reaches them only through these functions.

-- ============================================================ settings, accounts, categories
create table if not exists acc_settings (
  shop_id uuid primary key references shops (id) on delete cascade,
  tax_pct numeric(5, 2) not null default 0 check (tax_pct between 0 and 30),
  service_pct numeric(5, 2) not null default 0 check (service_pct between 0 and 30),
  decimals int not null default 0 check (decimals between 0 and 2),
  receipt_header text not null default '' check (length(receipt_header) <= 120),
  hide_cards text[] not null default '{}',
  updated_by uuid references profiles (id),
  updated_at timestamptz not null default now()
);
alter table acc_settings enable row level security;

create table if not exists acc_accounts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  name text not null check (length(name) between 2 and 40),
  kind text not null check (kind in ('cash', 'wallet', 'instapay', 'bank', 'custom')),
  pay_method text check (pay_method in ('cash', 'wallet', 'instapay', 'card', 'other')),   -- POS sales paid this way land here
  active boolean not null default true,
  sort int not null default 0,
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  unique (shop_id, name)
);
create unique index if not exists acc_accounts_pay on acc_accounts (shop_id, pay_method) where pay_method is not null;
alter table acc_accounts enable row level security;

create table if not exists acc_categories (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{2,30}$'),
  name text not null check (length(name) between 2 and 30),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (shop_id, key)
);
alter table acc_categories enable row level security;

/** Creates the default accounts and categories the first time (zero setup for a new shop). */
create or replace function acc_ensure(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from acc_accounts where shop_id = p_shop) then
    insert into acc_accounts (shop_id, name, kind, pay_method, sort) values
      (p_shop, 'الخزنة (كاش)', 'cash', 'cash', 1), (p_shop, 'فودافون كاش', 'wallet', 'wallet', 2),
      (p_shop, 'إنستاباي', 'instapay', 'instapay', 3), (p_shop, 'البنك / الكارت', 'bank', 'card', 4)
    on conflict do nothing;
  end if;
  if not exists (select 1 from acc_categories where shop_id = p_shop) then
    insert into acc_categories (shop_id, key, name) values
      (p_shop, 'rent', 'إيجار'), (p_shop, 'bills', 'كهربا ومية ونت'), (p_shop, 'supplies', 'منتجات وأدوات'),
      (p_shop, 'salaries', 'مرتبات'), (p_shop, 'maintenance', 'صيانة'), (p_shop, 'other', 'تاني')
    on conflict do nothing;
  end if;
end $$;

/** The account a payment method lands in (falls back to the cash drawer). */
create or replace function acc_account_for(p_shop uuid, p_pay text) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select id from acc_accounts where shop_id = p_shop and active and pay_method =
       case p_pay when 'vodafone_cash' then 'wallet' else p_pay end),
    (select id from acc_accounts where shop_id = p_shop and kind = 'cash' and active order by sort limit 1),
    (select id from acc_accounts where shop_id = p_shop order by sort limit 1))
$$;

-- ============================================================ the ledger
create table if not exists acc_ledger (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null check (kind in ('sale', 'expense', 'transfer', 'supplier_payment', 'staff_payout', 'opening', 'adjust')),
  amount numeric(12, 2) not null check (amount > 0),
  from_account uuid references acc_accounts (id),
  to_account uuid references acc_accounts (id),
  receipt_id uuid references receipts (id) on delete set null,
  expense_id uuid references shop_expenses (id) on delete set null,
  ref_id uuid,                               -- supplier, staff move or shift it belongs to
  note text not null default '' check (length(note) <= 120),
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references profiles (id),
  void_reason text not null default '' check (length(void_reason) <= 100),
  check (from_account is not null or to_account is not null),
  check (from_account is distinct from to_account)
);
create index if not exists acc_ledger_shop on acc_ledger (shop_id, at desc);
create index if not exists acc_ledger_receipt on acc_ledger (receipt_id) where receipt_id is not null;
create index if not exists acc_ledger_expense on acc_ledger (expense_id) where expense_id is not null;
alter table acc_ledger enable row level security;

/** Balance of one account from the live ledger. */
create or replace function acc_balance(p_account uuid, p_until timestamptz default null) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when to_account = p_account then amount else -amount end), 0)
  from acc_ledger where voided_at is null and (to_account = p_account or from_account = p_account)
    and (p_until is null or at < p_until)
$$;

-- Money rows are kept for ever (deleting the whole shop still cascades).
create or replace function acc_no_delete() returns trigger language plpgsql as $$
begin
  if exists (select 1 from shops where id = old.shop_id) then
    raise exception 'السجلات دي مبتتمسحش. تقدر تلغيها.' using errcode = 'P0001';
  end if;
  return old;
end $$;

-- ============================================================ sales and expenses move the balances
/** A sale (receipt) lands in the account of its payment method; voiding the receipt voids its row. */
create or replace function acc_on_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform acc_ensure(new.shop_id);
    if new.total > 0 then
      insert into acc_ledger (shop_id, at, kind, amount, to_account, receipt_id, note, created_by)
      values (new.shop_id, new.created_at, 'sale', new.total, acc_account_for(new.shop_id, new.pay_method), new.id, 'فاتورة #' || new.no, new.created_by);
    end if;
  elsif new.voided_at is not null and old.voided_at is null then
    update acc_ledger set voided_at = new.voided_at, voided_by = new.voided_by, void_reason = 'الفاتورة اتلغت'
      where receipt_id = new.id and voided_at is null;
  end if;
  return new;
end $$;
drop trigger if exists receipts_acc on receipts;
create trigger receipts_acc after insert or update of voided_at on receipts for each row execute function acc_on_receipt();

-- expenses: any category of the shop, an account it is paid from, void instead of delete
alter table shop_expenses drop constraint if exists shop_expenses_category_check;
alter table shop_expenses add constraint shop_expenses_category_check check (category ~ '^[a-z0-9_]{2,30}$');
alter table shop_expenses add column if not exists account_id uuid references acc_accounts (id);
alter table shop_expenses add column if not exists recurring_id uuid;
alter table shop_expenses add column if not exists voided_at timestamptz;
alter table shop_expenses add column if not exists voided_by uuid references profiles (id);

create or replace function acc_on_expense() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform acc_ensure(new.shop_id);
    insert into acc_ledger (shop_id, at, kind, amount, from_account, expense_id, note, created_by)
    values (new.shop_id, coalesce(new.created_at, now()), 'expense', new.amount,
            coalesce(new.account_id, acc_account_for(new.shop_id, 'cash')), new.id, left(new.note, 120), new.created_by);
  elsif new.voided_at is not null and old.voided_at is null then
    update acc_ledger set voided_at = new.voided_at, voided_by = new.voided_by, void_reason = 'المصروف اتلغى'
      where expense_id = new.id and voided_at is null;
  end if;
  return new;
end $$;
drop trigger if exists shop_expenses_acc on shop_expenses;
create trigger shop_expenses_acc after insert or update of voided_at on shop_expenses for each row execute function acc_on_expense();
drop trigger if exists shop_expenses_no_delete on shop_expenses;
create trigger shop_expenses_no_delete before delete on shop_expenses for each row execute function acc_no_delete();

-- the old add / delete keep working: any active category of the shop; «delete» now voids
create or replace function shop_expense_add(p_shop uuid, p_category text, p_amount int, p_note text default '', p_day date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  perform require_owner(p_shop);
  perform acc_ensure(p_shop);
  if not exists (select 1 from acc_categories where shop_id = p_shop and key = p_category and active) then
    raise exception 'اختار نوع المصروف.' using errcode = 'P0001';
  end if;
  if coalesce(p_amount, 0) < 1 or p_amount > 10000000 then raise exception 'اكتب المبلغ.' using errcode = 'P0001'; end if;
  insert into shop_expenses (shop_id, day, category, amount, note, created_by)
  values (p_shop, coalesce(p_day, (now() at time zone 'Africa/Cairo')::date), p_category, p_amount, left(trim(coalesce(p_note, '')), 120), auth.uid())
  returning id into id_;
  return id_;
end $$;

create or replace function shop_expense_delete(p_expense uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e shop_expenses;
begin
  select * into e from shop_expenses where id = p_expense;
  if e.id is null then raise exception 'المصروف ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(e.shop_id);
  update shop_expenses set voided_at = now(), voided_by = auth.uid() where id = p_expense and voided_at is null;
end $$;

create or replace function shop_expenses_list(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object('category_name', coalesce(c.name, e.category),
                                                                      'account_name', a.name) order by e.day desc, e.created_at desc)
                   from shop_expenses e left join acc_categories c on c.shop_id = e.shop_id and c.key = e.category
                        left join acc_accounts a on a.id = e.account_id
                   where e.shop_id = p_shop and e.day between p_from and p_to and e.voided_at is null), '[]'::jsonb);
end $$;

/** pro+: an expense paid from a chosen account, in a chosen category. */
create or replace function acc_expense_add(p_shop uuid, p_category text, p_amount numeric, p_account uuid default null,
                                           p_note text default '', p_day date default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  perform acc_ensure(p_shop);
  if not exists (select 1 from acc_categories where shop_id = p_shop and key = p_category and active) then
    raise exception 'اختار نوع المصروف.' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > 10000000 or p_amount <> round(p_amount) then
    raise exception 'اكتب المبلغ بالجنيه.' using errcode = 'P0001';
  end if;
  if p_account is not null and not exists (select 1 from acc_accounts where id = p_account and shop_id = p_shop and active) then
    raise exception 'الحساب ده مش في محلك.' using errcode = 'P0001';
  end if;
  insert into shop_expenses (shop_id, day, category, amount, note, created_by, account_id)
  values (p_shop, coalesce(p_day, (now() at time zone 'Africa/Cairo')::date), p_category, p_amount::int,
          left(trim(coalesce(p_note, '')), 120), auth.uid(), p_account)
  returning id into id_;
  return id_;
end $$;

-- recurring expenses (monthly rent...): added once a month on their day, the next time the books are opened
create table if not exists acc_recurring (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  category text not null,
  amount int not null check (amount between 1 and 10000000),
  day int not null check (day between 1 and 28),
  account_id uuid references acc_accounts (id),
  note text not null default '' check (length(note) <= 120),
  active boolean not null default true,
  last_month text,
  created_by uuid references profiles (id),
  created_at timestamptz not null default now()
);
alter table acc_recurring enable row level security;

create or replace function acc_run_recurring(p_shop uuid) returns int
language plpgsql security definer set search_path = public as $$
declare r acc_recurring; mk text := month_key(now()); today int := extract(day from now() at time zone 'Africa/Cairo')::int; n int := 0;
begin
  for r in select * from acc_recurring where shop_id = p_shop and active and day <= today and last_month is distinct from mk for update loop
    insert into shop_expenses (shop_id, day, category, amount, note, created_by, account_id, recurring_id)
    values (p_shop, (date_trunc('month', now() at time zone 'Africa/Cairo') + make_interval(days => r.day - 1))::date,
            r.category, r.amount, left(coalesce(nullif(r.note, ''), 'مصروف شهري'), 120), r.created_by, r.account_id, r.id);
    update acc_recurring set last_month = mk where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function acc_recurring_save(p_shop uuid, p_id uuid, p_category text, p_amount int, p_day int,
                                              p_account uuid default null, p_note text default '', p_active boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  perform acc_ensure(p_shop);
  if not exists (select 1 from acc_categories where shop_id = p_shop and key = p_category) then raise exception 'اختار نوع المصروف.' using errcode = 'P0001'; end if;
  if coalesce(p_amount, 0) < 1 then raise exception 'اكتب المبلغ.' using errcode = 'P0001'; end if;
  if coalesce(p_day, 0) not between 1 and 28 then raise exception 'اليوم من 1 لـ 28.' using errcode = 'P0001'; end if;
  if p_account is not null and not exists (select 1 from acc_accounts where id = p_account and shop_id = p_shop) then
    raise exception 'الحساب ده مش في محلك.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into acc_recurring (shop_id, category, amount, day, account_id, note, active, created_by)
    values (p_shop, p_category, p_amount, p_day, p_account, left(trim(coalesce(p_note, '')), 120), coalesce(p_active, true), auth.uid())
    returning id into id_;
  else
    update acc_recurring set category = p_category, amount = p_amount, day = p_day, account_id = p_account,
      note = left(trim(coalesce(p_note, '')), 120), active = coalesce(p_active, true)
    where id = p_id and shop_id = p_shop returning id into id_;
    if id_ is null then raise exception 'مش موجود.' using errcode = 'P0001'; end if;
  end if;
  return id_;
end $$;

-- ============================================================ accounts, transfers, categories, settings (owner)
create or replace function acc_account_save(p_shop uuid, p_id uuid, p_name text, p_kind text default 'custom',
                                            p_active boolean default true, p_opening numeric default 0) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid; nm text := trim(coalesce(p_name, ''));
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  perform acc_ensure(p_shop);
  if length(nm) not between 2 and 40 then raise exception 'اسم الحساب من 2 لـ 40 حرف.' using errcode = 'P0001'; end if;
  if p_kind not in ('cash', 'wallet', 'instapay', 'bank', 'custom') then raise exception 'نوع مش مظبوط.' using errcode = 'P0001'; end if;
  if exists (select 1 from acc_accounts where shop_id = p_shop and name = nm and id is distinct from p_id) then
    raise exception 'فيه حساب بنفس الاسم.' using errcode = 'P0001';
  end if;
  if p_id is null then
    if (select count(*) from acc_accounts where shop_id = p_shop) >= 20 then raise exception 'أقصى عدد 20 حساب.' using errcode = 'P0001'; end if;
    insert into acc_accounts (shop_id, name, kind, active, sort, created_by)
    values (p_shop, nm, p_kind, coalesce(p_active, true), 10 + (select count(*) from acc_accounts where shop_id = p_shop), auth.uid())
    returning id into id_;
    if coalesce(p_opening, 0) > 0 then
      insert into acc_ledger (shop_id, kind, amount, to_account, note, created_by) values (p_shop, 'opening', round(p_opening, 2), id_, 'رصيد أول المدة', auth.uid());
    end if;
  else
    update acc_accounts set name = nm, kind = p_kind, active = coalesce(p_active, true) where id = p_id and shop_id = p_shop returning id into id_;
    if id_ is null then raise exception 'الحساب ده مش في محلك.' using errcode = 'P0001'; end if;
  end if;
  return id_;
end $$;

/** Money between two of the shop's accounts (e.g. the drawer to the bank). */
create or replace function acc_transfer(p_shop uuid, p_from uuid, p_to uuid, p_amount numeric, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  if p_from = p_to then raise exception 'اختار حسابين مختلفين.' using errcode = 'P0001'; end if;
  if (select count(*) from acc_accounts where shop_id = p_shop and id in (p_from, p_to)) <> 2 then
    raise exception 'الحسابات دي مش في محلك.' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then raise exception 'اكتب المبلغ.' using errcode = 'P0001'; end if;
  insert into acc_ledger (shop_id, kind, amount, from_account, to_account, note, created_by)
  values (p_shop, 'transfer', round(p_amount, 2), p_from, p_to, left(trim(coalesce(p_note, '')), 120), auth.uid()) returning id into id_;
  return id_;
end $$;

/** Voids one manual ledger row (transfer / opening / adjust). Sales and expenses are voided from their own screens. */
create or replace function acc_void(p_row uuid, p_reason text default '') returns void
language plpgsql security definer set search_path = public as $$
declare l acc_ledger;
begin
  select * into l from acc_ledger where id = p_row;
  if l.id is null then raise exception 'مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(l.shop_id);
  perform require_tier(l.shop_id, 2);
  if l.kind not in ('transfer', 'opening', 'adjust') then raise exception 'الغي ده من مكانه (الفاتورة أو المصروف أو المورد أو الحلاق).' using errcode = 'P0001'; end if;
  update acc_ledger set voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(coalesce(p_reason, '')), 100)
  where id = p_row and voided_at is null;
end $$;

create or replace function acc_category_save(p_shop uuid, p_key text, p_name text, p_active boolean default true) returns text
language plpgsql security definer set search_path = public as $$
declare k text := coalesce(nullif(trim(p_key), ''), 'c' || substr(md5(gen_random_uuid()::text), 1, 8));
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  perform acc_ensure(p_shop);
  if length(trim(coalesce(p_name, ''))) not between 2 and 30 then raise exception 'الاسم من 2 لـ 30 حرف.' using errcode = 'P0001'; end if;
  if k !~ '^[a-z0-9_]{2,30}$' then raise exception 'مفتاح مش مظبوط.' using errcode = 'P0001'; end if;
  if not exists (select 1 from acc_categories where shop_id = p_shop and key = k)
     and (select count(*) from acc_categories where shop_id = p_shop) >= 40 then
    raise exception 'أقصى عدد 40 نوع.' using errcode = 'P0001';
  end if;
  insert into acc_categories (shop_id, key, name, active) values (p_shop, k, trim(p_name), coalesce(p_active, true))
  on conflict (shop_id, key) do update set name = excluded.name, active = excluded.active;
  return k;
end $$;

/** chain: tax / service %, decimals, a header line on invoices and which report cards show. */
create or replace function acc_settings_set(p_shop uuid, p_tax numeric, p_service numeric, p_decimals int, p_header text, p_hide_cards text[])
returns void language plpgsql security definer set search_path = public as $$
declare k text;
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 1);
  foreach k in array coalesce(p_hide_cards, '{}') loop
    if k not in ('pnl', 'cashflow', 'expenses', 'barbers', 'services', 'products', 'customers') then
      raise exception 'كارت مش معروف.' using errcode = 'P0001';
    end if;
  end loop;
  insert into acc_settings (shop_id, tax_pct, service_pct, decimals, receipt_header, hide_cards, updated_by, updated_at)
  values (p_shop, coalesce(p_tax, 0), coalesce(p_service, 0), coalesce(p_decimals, 0), left(trim(coalesce(p_header, '')), 120),
          coalesce(p_hide_cards, '{}'), auth.uid(), now())
  on conflict (shop_id) do update set tax_pct = excluded.tax_pct, service_pct = excluded.service_pct, decimals = excluded.decimals,
    receipt_header = excluded.receipt_header, hide_cards = excluded.hide_cards, updated_by = excluded.updated_by, updated_at = now();
end $$;

/** The invoice settings every desk needs (staff, any tier): tax / service %, decimals, header line. */
create or replace function acc_settings_get(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare st acc_settings;
begin
  perform require_staff(p_shop);
  select * into st from acc_settings where shop_id = p_shop;
  return jsonb_build_object('tax_pct', coalesce(st.tax_pct, 0), 'service_pct', coalesce(st.service_pct, 0),
    'decimals', coalesce(st.decimals, 0), 'receipt_header', coalesce(st.receipt_header, ''),
    'hide_cards', to_jsonb(coalesce(st.hide_cards, '{}')), 'tier', shop_tier(p_shop));
end $$;

/** Everything the «الحسابات» screens need to draw (staff of a pro+ shop; balances for the owner only). */
create or replace function acc_overview(p_shop uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Africa/Cairo')::date; own boolean := is_shop_owner(p_shop); st acc_settings;
begin
  perform require_staff(p_shop);
  perform require_tier(p_shop, 2);
  perform acc_ensure(p_shop);
  if own then perform acc_run_recurring(p_shop); end if;
  select * into st from acc_settings where shop_id = p_shop;
  return jsonb_build_object(
    'owner', own, 'tier', shop_tier(p_shop),
    'settings', jsonb_build_object('tax_pct', coalesce(st.tax_pct, 0), 'service_pct', coalesce(st.service_pct, 0),
                                   'decimals', coalesce(st.decimals, 0), 'receipt_header', coalesce(st.receipt_header, ''),
                                   'hide_cards', to_jsonb(coalesce(st.hide_cards, '{}'))),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'kind', a.kind, 'pay_method', a.pay_method,
                                                              'active', a.active, 'balance', case when own then acc_balance(a.id) end) order by a.sort)
                          from acc_accounts a where a.shop_id = p_shop), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'active', c.active) order by c.created_at)
                            from acc_categories c where c.shop_id = p_shop), '[]'::jsonb),
    'today', jsonb_build_object(
       'sales', (select coalesce(sum(total), 0) from receipts where shop_id = p_shop and voided_at is null and (created_at at time zone 'Africa/Cairo')::date = d),
       'invoices', (select count(*) from receipts where shop_id = p_shop and voided_at is null and (created_at at time zone 'Africa/Cairo')::date = d),
       'expenses', case when own then (select coalesce(sum(amount), 0) from shop_expenses where shop_id = p_shop and voided_at is null and day = d) end),
    'shift', (select to_jsonb(s) from acc_shifts s where s.shop_id = p_shop and s.closed_at is null),
    'recurring', case when own then coalesce((select jsonb_agg(to_jsonb(r) order by r.day) from acc_recurring r where r.shop_id = p_shop), '[]'::jsonb) end,
    'supplier_due', case when own then (select coalesce(sum(acc_supplier_due(id)), 0) from acc_suppliers where shop_id = p_shop) end,
    'low_stock', (select count(*) from shop_items i where i.shop_id = p_shop and i.active and i.track_stock and i.stock <= i.low_stock));
end $$;

-- ============================================================ daily shift (open / close with the cash count)
create table if not exists acc_shifts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  opened_at timestamptz not null default now(),
  opened_by uuid references profiles (id),
  opening_cash numeric(12, 2) not null check (opening_cash >= 0),
  closed_at timestamptz,
  closed_by uuid references profiles (id),
  expected_cash numeric(12, 2),
  counted_cash numeric(12, 2),
  diff numeric(12, 2),
  note text not null default '' check (length(note) <= 200)
);
create unique index if not exists acc_shifts_open on acc_shifts (shop_id) where closed_at is null;
create index if not exists acc_shifts_shop on acc_shifts (shop_id, opened_at desc);
alter table acc_shifts enable row level security;
drop trigger if exists acc_shifts_no_delete on acc_shifts;
create trigger acc_shifts_no_delete before delete on acc_shifts for each row execute function acc_no_delete();

/** Cash that went in and out of the drawer since a moment (live rows). */
create or replace function acc_cash_moves(p_shop uuid, p_since timestamptz, p_until timestamptz default null) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when l.to_account = a.id then l.amount else -l.amount end), 0)
  from acc_ledger l join acc_accounts a on a.id in (l.from_account, l.to_account) and a.kind = 'cash' and a.shop_id = p_shop
  where l.shop_id = p_shop and l.voided_at is null and l.at >= p_since and (p_until is null or l.at < p_until)
$$;

create or replace function acc_shift_open(p_shop uuid, p_opening numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s acc_shifts;
begin
  perform require_staff(p_shop);
  perform require_tier(p_shop, 2);
  perform acc_ensure(p_shop);
  if p_opening is null or p_opening < 0 or p_opening > 10000000 then raise exception 'اكتب الفلوس اللي في الدرج.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = p_shop for update;
  if exists (select 1 from acc_shifts where shop_id = p_shop and closed_at is null) then raise exception 'فيه وردية مفتوحة. اقفلها الأول.' using errcode = 'P0001'; end if;
  insert into acc_shifts (shop_id, opened_by, opening_cash) values (p_shop, auth.uid(), round(p_opening, 2)) returning * into s;
  return to_jsonb(s);
end $$;

/** Z-report of a shift: sales by payment, expenses, cash expected vs counted. */
create or replace function acc_shift_report(p_shift uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s acc_shifts; till timestamptz;
begin
  select * into s from acc_shifts where id = p_shift;
  if s.id is null then raise exception 'الوردية دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_staff(s.shop_id);
  till := coalesce(s.closed_at, now());
  return to_jsonb(s) || jsonb_build_object(
    'opened_by_name', (select full_name from profiles where id = s.opened_by),
    'closed_by_name', (select full_name from profiles where id = s.closed_by),
    'invoices', (select count(*) from receipts r where r.shop_id = s.shop_id and r.voided_at is null and r.created_at >= s.opened_at and r.created_at < till),
    'sales', (select coalesce(sum(total), 0) from receipts r where r.shop_id = s.shop_id and r.voided_at is null and r.created_at >= s.opened_at and r.created_at < till),
    'discounts', (select coalesce(sum(discount), 0) from receipts r where r.shop_id = s.shop_id and r.voided_at is null and r.created_at >= s.opened_at and r.created_at < till),
    'voided', (select count(*) from receipts r where r.shop_id = s.shop_id and r.voided_at is not null and r.created_at >= s.opened_at and r.created_at < till),
    'by_pay', coalesce((select jsonb_object_agg(pay_method, a) from (select pay_method, sum(total) a from receipts r
                         where r.shop_id = s.shop_id and r.voided_at is null and r.created_at >= s.opened_at and r.created_at < till group by 1) x), '{}'::jsonb),
    'cash_moves', acc_cash_moves(s.shop_id, s.opened_at, till),
    'expected_now', s.opening_cash + acc_cash_moves(s.shop_id, s.opened_at, till));
end $$;

/** Close the shift with the cash counted; any difference is recorded (and adjusts the drawer) with a note. */
create or replace function acc_shift_close(p_shop uuid, p_counted numeric, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare s acc_shifts; exp_ numeric; d numeric; cash uuid;
begin
  perform require_staff(p_shop);
  perform require_tier(p_shop, 2);
  if p_counted is null or p_counted < 0 or p_counted > 10000000 then raise exception 'اكتب الفلوس اللي عدّيتها.' using errcode = 'P0001'; end if;
  select * into s from acc_shifts where shop_id = p_shop and closed_at is null for update;
  if s.id is null then raise exception 'مفيش وردية مفتوحة.' using errcode = 'P0001'; end if;
  exp_ := s.opening_cash + acc_cash_moves(p_shop, s.opened_at, now());
  d := round(p_counted, 2) - exp_;
  if d <> 0 and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'فيه فرق في الفلوس. اكتب السبب.' using errcode = 'P0001'; end if;
  update acc_shifts set closed_at = now(), closed_by = auth.uid(), expected_cash = exp_, counted_cash = round(p_counted, 2), diff = d,
    note = left(trim(coalesce(p_note, '')), 200) where id = s.id;
  if d <> 0 then
    cash := acc_account_for(p_shop, 'cash');
    insert into acc_ledger (shop_id, kind, amount, from_account, to_account, ref_id, note, created_by)
    values (p_shop, 'adjust', abs(d), case when d < 0 then cash end, case when d > 0 then cash end, s.id,
            left('فرق الوردية: ' || trim(coalesce(p_note, '')), 120), auth.uid());
  end if;
  return acc_shift_report(s.id);
end $$;

create or replace function acc_shifts_list(p_shop uuid, p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  return coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object('closed_by_name', (select full_name from profiles where id = s.closed_by))
                                    order by s.opened_at desc)
                   from (select * from acc_shifts where shop_id = p_shop order by opened_at desc limit least(greatest(p_limit, 1), 100)) s), '[]'::jsonb);
end $$;

-- ============================================================ staff pay (owner only)
create table if not exists acc_staff (
  chair_id uuid primary key references chairs (id) on delete cascade,
  shop_id uuid not null references shops (id) on delete cascade,
  salary_monthly numeric(12, 2) not null default 0 check (salary_monthly between 0 and 10000000),
  rates jsonb not null default '{}'::jsonb,           -- {service_key: pct} overrides chairs.commission_pct
  updated_at timestamptz not null default now()
);
alter table acc_staff enable row level security;

create table if not exists acc_staff_moves (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  chair_id uuid not null references chairs (id) on delete cascade,
  kind text not null check (kind in ('advance', 'deduction', 'bonus', 'payout')),
  amount numeric(12, 2) not null check (amount > 0 and amount <= 10000000),
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  account_id uuid references acc_accounts (id),
  note text not null default '' check (length(note) <= 120),
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references profiles (id)
);
create index if not exists acc_staff_moves_chair on acc_staff_moves (chair_id, month);
alter table acc_staff_moves enable row level security;
drop trigger if exists acc_staff_moves_no_delete on acc_staff_moves;
create trigger acc_staff_moves_no_delete before delete on acc_staff_moves for each row execute function acc_no_delete();

create or replace function acc_staff_set(p_chair uuid, p_salary numeric, p_rates jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs; k text; v jsonb;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  perform require_tier(c.shop_id, 2);
  if p_salary is null or p_salary < 0 or p_salary > 10000000 then raise exception 'المرتب مش مظبوط.' using errcode = 'P0001'; end if;
  if jsonb_typeof(coalesce(p_rates, '{}'::jsonb)) <> 'object' then raise exception 'النسب مش مظبوطة.' using errcode = 'P0001'; end if;
  for k, v in select * from jsonb_each(coalesce(p_rates, '{}'::jsonb)) loop
    if not exists (select 1 from service_catalog where key = k) then raise exception 'خدمة مش معروفة.' using errcode = 'P0001'; end if;
    if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 100 then raise exception 'النسبة من 0 لـ 100.' using errcode = 'P0001'; end if;
  end loop;
  insert into acc_staff (chair_id, shop_id, salary_monthly, rates, updated_at) values (c.id, c.shop_id, round(p_salary, 2), coalesce(p_rates, '{}'::jsonb), now())
  on conflict (chair_id) do update set salary_monthly = excluded.salary_monthly, rates = excluded.rates, updated_at = now();
end $$;

/** Advance (سلفة), deduction, bonus or payout for one barber. Advances and payouts take money out of an account. */
create or replace function acc_staff_move(p_chair uuid, p_kind text, p_amount numeric, p_month text default null,
                                          p_account uuid default null, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare c chairs; id_ uuid; mk text := coalesce(p_month, month_key(now())); acc uuid;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  perform require_tier(c.shop_id, 2);
  perform acc_ensure(c.shop_id);
  if p_kind not in ('advance', 'deduction', 'bonus', 'payout') then raise exception 'نوع مش مظبوط.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then raise exception 'اكتب المبلغ.' using errcode = 'P0001'; end if;
  if mk !~ '^\d{4}-\d{2}$' then raise exception 'الشهر مش مظبوط.' using errcode = 'P0001'; end if;
  if p_account is not null and not exists (select 1 from acc_accounts where id = p_account and shop_id = c.shop_id) then
    raise exception 'الحساب ده مش في محلك.' using errcode = 'P0001';
  end if;
  acc := case when p_kind in ('advance', 'payout') then coalesce(p_account, acc_account_for(c.shop_id, 'cash')) end;
  insert into acc_staff_moves (shop_id, chair_id, kind, amount, month, account_id, note, created_by)
  values (c.shop_id, c.id, p_kind, round(p_amount, 2), mk, acc, left(trim(coalesce(p_note, '')), 120), auth.uid()) returning id into id_;
  if acc is not null then
    insert into acc_ledger (shop_id, kind, amount, from_account, ref_id, note, created_by)
    values (c.shop_id, 'staff_payout', round(p_amount, 2), acc, id_,
            left((case p_kind when 'advance' then 'سلفة ' else 'قبض ' end) || c.barber_name, 120), auth.uid());
  end if;
  return id_;
end $$;

create or replace function acc_staff_move_void(p_move uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m acc_staff_moves;
begin
  select * into m from acc_staff_moves where id = p_move;
  if m.id is null then raise exception 'مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(m.shop_id);
  update acc_staff_moves set voided_at = now(), voided_by = auth.uid() where id = p_move and voided_at is null;
  update acc_ledger set voided_at = now(), voided_by = auth.uid(), void_reason = 'اتلغت' where ref_id = p_move and kind = 'staff_payout' and voided_at is null;
end $$;

/** One barber's month: sales, commission per service, salary, bonus, advances, deductions, payouts and what is due. */
create or replace function acc_staff_statement(p_chair uuid, p_month text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c chairs; st acc_staff; mk text := coalesce(p_month, month_key(now())); m0 date; m1 date;
        sales numeric; comm numeric; adv numeric; ded numeric; bon numeric; paid numeric;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  perform require_tier(c.shop_id, 2);
  if mk !~ '^\d{4}-\d{2}$' then raise exception 'الشهر مش مظبوط.' using errcode = 'P0001'; end if;
  select * into st from acc_staff where chair_id = c.id;
  m0 := (mk || '-01')::date; m1 := (m0 + interval '1 month')::date;
  with lines as (
    select l->>'key' as k, line_kind(l) as kind, line_total(l)::numeric as amount
    from receipts r, jsonb_array_elements(r.items) l
    where r.shop_id = c.shop_id and r.voided_at is null and r.barber = c.barber_name
      and (r.created_at at time zone 'Africa/Cairo')::date >= m0 and (r.created_at at time zone 'Africa/Cairo')::date < m1
  )
  select coalesce(sum(amount), 0),
         coalesce(sum(case when kind = 'service' then amount * coalesce((st.rates->>k)::numeric, c.commission_pct) / 100 else 0 end), 0)
  into sales, comm from lines;
  select coalesce(sum(amount) filter (where kind = 'advance'), 0), coalesce(sum(amount) filter (where kind = 'deduction'), 0),
         coalesce(sum(amount) filter (where kind = 'bonus'), 0), coalesce(sum(amount) filter (where kind = 'payout'), 0)
  into adv, ded, bon, paid from acc_staff_moves where chair_id = c.id and month = mk and voided_at is null;
  comm := round(comm, 2);
  return jsonb_build_object('chair_id', c.id, 'barber', c.barber_name, 'month', mk, 'sales', sales, 'commission', comm,
    'commission_pct', c.commission_pct, 'rates', coalesce(st.rates, '{}'::jsonb),
    'salary', coalesce(st.salary_monthly, 0), 'bonus', bon, 'advances', adv, 'deductions', ded, 'paid', paid,
    'due', coalesce(st.salary_monthly, 0) + comm + bon - adv - ded - paid,
    'moves', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc) from acc_staff_moves m where m.chair_id = c.id and m.month = mk), '[]'::jsonb));
end $$;

create or replace function acc_staff_list(p_shop uuid, p_month text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  return coalesce((select jsonb_agg(acc_staff_statement(c.id, p_month) order by c.position) from chairs c where c.shop_id = p_shop), '[]'::jsonb);
end $$;

-- ============================================================ suppliers and purchases
create table if not exists acc_suppliers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  name text not null check (length(name) between 2 and 60),
  phone text check (phone is null or phone ~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$'),
  note text not null default '' check (length(note) <= 200),
  active boolean not null default true,
  created_by uuid references profiles (id),
  created_at timestamptz not null default now()
);
alter table acc_suppliers enable row level security;

create table if not exists acc_purchases (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  supplier_id uuid not null references acc_suppliers (id),
  day date not null,
  lines jsonb not null,                       -- [{item_id, name, qty, cost, total}]
  total numeric(12, 2) not null check (total >= 0),
  note text not null default '' check (length(note) <= 200),
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references profiles (id)
);
create index if not exists acc_purchases_supplier on acc_purchases (supplier_id, day desc);
alter table acc_purchases enable row level security;
drop trigger if exists acc_purchases_no_delete on acc_purchases;
create trigger acc_purchases_no_delete before delete on acc_purchases for each row execute function acc_no_delete();
drop trigger if exists acc_ledger_no_delete on acc_ledger;
create trigger acc_ledger_no_delete before delete on acc_ledger for each row execute function acc_no_delete();

alter table stock_moves drop constraint if exists stock_moves_reason_check;
alter table stock_moves add constraint stock_moves_reason_check check (reason in ('restock', 'adjust', 'sale', 'void', 'purchase', 'purchase_void'));

/** What the shop still owes a supplier: live purchases minus live payments. */
create or replace function acc_supplier_due(p_supplier uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select (select coalesce(sum(total), 0) from acc_purchases where supplier_id = p_supplier and voided_at is null)
       - (select coalesce(sum(amount), 0) from acc_ledger where ref_id = p_supplier and kind = 'supplier_payment' and voided_at is null)
$$;

create or replace function acc_supplier_save(p_shop uuid, p_id uuid, p_name text, p_phone text default null, p_note text default '',
                                             p_active boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid; ph text := clean_phone(p_phone);
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  if length(trim(coalesce(p_name, ''))) not between 2 and 60 then raise exception 'اكتب اسم المورد.' using errcode = 'P0001'; end if;
  if p_id is null then
    insert into acc_suppliers (shop_id, name, phone, note, active, created_by)
    values (p_shop, trim(p_name), ph, left(trim(coalesce(p_note, '')), 200), coalesce(p_active, true), auth.uid()) returning id into id_;
  else
    update acc_suppliers set name = trim(p_name), phone = ph, note = left(trim(coalesce(p_note, '')), 200), active = coalesce(p_active, true)
    where id = p_id and shop_id = p_shop returning id into id_;
    if id_ is null then raise exception 'المورد ده مش في محلك.' using errcode = 'P0001'; end if;
  end if;
  return id_;
end $$;

/** A purchase invoice: stock comes in (products in the shop's list), the amount is owed; pay part now if given. */
create or replace function acc_purchase_add(p_supplier uuid, p_lines jsonb, p_paid numeric default 0, p_account uuid default null,
                                            p_note text default '', p_day date default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare sp acc_suppliers; it jsonb; i shop_items; q int; cost_ numeric; clean jsonb := '[]'::jsonb; tot numeric := 0; id_ uuid;
begin
  select * into sp from acc_suppliers where id = p_supplier;
  if sp.id is null then raise exception 'المورد ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(sp.shop_id);
  perform require_tier(sp.shop_id, 2);
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'ضيف الأصناف.' using errcode = 'P0001'; end if;
  if jsonb_array_length(p_lines) > 50 then raise exception 'أصناف كتير.' using errcode = 'P0001'; end if;
  insert into acc_purchases (shop_id, supplier_id, day, lines, total, note, created_by)
  values (sp.shop_id, sp.id, coalesce(p_day, (now() at time zone 'Africa/Cairo')::date), '[]'::jsonb, 0, left(trim(coalesce(p_note, '')), 200), auth.uid())
  returning id into id_;
  for it in select * from jsonb_array_elements(p_lines) loop
    q := (it->>'qty')::int; cost_ := (it->>'cost')::numeric;
    if q is null or q not between 1 and 100000 then raise exception 'الكمية مش مظبوطة.' using errcode = 'P0001'; end if;
    if cost_ is null or cost_ < 0 or cost_ > 100000 then raise exception 'التكلفة مش مظبوطة.' using errcode = 'P0001'; end if;
    select * into i from shop_items where id = (it->>'item_id')::uuid and shop_id = sp.shop_id for update;
    if i.id is null then raise exception 'صنف مش معروف.' using errcode = 'P0001'; end if;
    if i.track_stock then
      update shop_items set stock = stock + q, cost = round(cost_)::int where id = i.id returning * into i;
      insert into stock_moves (shop_id, item_id, delta, reason, note, stock_after, created_by)
      values (sp.shop_id, i.id, q, 'purchase', left('شراء من ' || sp.name, 100), i.stock, auth.uid());
    else
      update shop_items set cost = round(cost_)::int where id = i.id;
    end if;
    clean := clean || jsonb_build_array(jsonb_build_object('item_id', i.id, 'name', i.name, 'qty', q, 'cost', cost_, 'total', round(q * cost_, 2)));
    tot := tot + round(q * cost_, 2);
  end loop;
  update acc_purchases set lines = clean, total = tot where id = id_;
  if coalesce(p_paid, 0) > 0 then perform acc_supplier_pay(sp.id, least(p_paid, tot), p_account, 'دفعة مع الفاتورة'); end if;
  return id_;
end $$;

create or replace function acc_supplier_pay(p_supplier uuid, p_amount numeric, p_account uuid default null, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare sp acc_suppliers; id_ uuid; acc uuid;
begin
  select * into sp from acc_suppliers where id = p_supplier;
  if sp.id is null then raise exception 'المورد ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(sp.shop_id);
  perform require_tier(sp.shop_id, 2);
  perform acc_ensure(sp.shop_id);
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then raise exception 'اكتب المبلغ.' using errcode = 'P0001'; end if;
  if p_account is not null and not exists (select 1 from acc_accounts where id = p_account and shop_id = sp.shop_id) then
    raise exception 'الحساب ده مش في محلك.' using errcode = 'P0001';
  end if;
  acc := coalesce(p_account, acc_account_for(sp.shop_id, 'cash'));
  insert into acc_ledger (shop_id, kind, amount, from_account, ref_id, note, created_by)
  values (sp.shop_id, 'supplier_payment', round(p_amount, 2), acc, sp.id, left(coalesce(nullif(trim(p_note), ''), 'دفعة لـ ' || sp.name), 120), auth.uid())
  returning id into id_;
  return id_;
end $$;

/** Voids a purchase: the stock it added goes back out (if it is still on the shelf). */
create or replace function acc_purchase_void(p_purchase uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p acc_purchases; l jsonb; i shop_items;
begin
  select * into p from acc_purchases where id = p_purchase for update;
  if p.id is null then raise exception 'مش موجودة.' using errcode = 'P0001'; end if;
  perform require_owner(p.shop_id);
  if p.voided_at is not null then return; end if;
  for l in select * from jsonb_array_elements(p.lines) loop
    select * into i from shop_items where id = (l->>'item_id')::uuid for update;
    if i.id is not null and i.track_stock then
      if i.stock < (l->>'qty')::int then raise exception 'مينفعش: «%» فاضل منه % بس.', i.name, i.stock using errcode = 'P0001'; end if;
      update shop_items set stock = stock - (l->>'qty')::int where id = i.id returning * into i;
      insert into stock_moves (shop_id, item_id, delta, reason, note, stock_after, created_by)
      values (p.shop_id, i.id, -(l->>'qty')::int, 'purchase_void', 'فاتورة شراء اتلغت', i.stock, auth.uid());
    end if;
  end loop;
  update acc_purchases set voided_at = now(), voided_by = auth.uid() where id = p.id;
end $$;

create or replace function acc_suppliers_list(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  return coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object('due', acc_supplier_due(s.id),
      'purchases', coalesce((select jsonb_agg(to_jsonb(p) order by p.day desc, p.created_at desc) from (select * from acc_purchases where supplier_id = s.id order by day desc limit 20) p), '[]'::jsonb),
      'payments', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'amount', l.amount, 'note', l.note, 'voided_at', l.voided_at) order by l.at desc)
                            from (select * from acc_ledger where ref_id = s.id and kind = 'supplier_payment' order by at desc limit 20) l), '[]'::jsonb))
    order by s.active desc, s.name) from acc_suppliers s where s.shop_id = p_shop), '[]'::jsonb);
end $$;

-- ============================================================ reports
/** The ledger between two Cairo days, newest first (owner). For the screen and the CSV export. */
create or replace function acc_ledger_list(p_shop uuid, p_from date, p_to date, p_account uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('id', l.id, 'at', l.at, 'kind', l.kind, 'amount', l.amount, 'note', l.note,
      'from', fa.name, 'to', ta.name, 'voided_at', l.voided_at, 'by', (select full_name from profiles where id = l.created_by)) x
    from acc_ledger l left join acc_accounts fa on fa.id = l.from_account left join acc_accounts ta on ta.id = l.to_account
    where l.shop_id = p_shop and (l.at at time zone 'Africa/Cairo')::date between p_from and p_to
      and (p_account is null or p_account in (l.from_account, l.to_account))
    order by l.at desc limit 1000) y), '[]'::jsonb);
end $$;

/**
 * The books between two Cairo days (owner, pro+): profit & loss by day and by month, cash flow per account,
 * expenses by category, top customers, sales per barber. Sales come from live invoices only.
 */
create or replace function acc_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz := (p_from::timestamp at time zone 'Africa/Cairo'); t1 timestamptz := ((p_to + 1)::timestamp at time zone 'Africa/Cairo');
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'pnl', (with days as (
        select d::date as day from generate_series(p_from, p_to, interval '1 day') d
      ), inc as (
        select (created_at at time zone 'Africa/Cairo')::date as day, sum(total) a from receipts
        where shop_id = p_shop and voided_at is null and created_at >= t0 and created_at < t1 group by 1
      ), exp as (
        select day, sum(amount) a from shop_expenses where shop_id = p_shop and voided_at is null and day between p_from and p_to group by 1
      ), stf as (
        select (created_at at time zone 'Africa/Cairo')::date as day, sum(amount) a from acc_staff_moves
        where shop_id = p_shop and voided_at is null and kind in ('advance', 'payout') and created_at >= t0 and created_at < t1 group by 1
      ), pur as (
        select day, sum(total) a from acc_purchases where shop_id = p_shop and voided_at is null and day between p_from and p_to group by 1
      ), rows_ as (
        select days.day, coalesce(inc.a, 0) income, coalesce(exp.a, 0) expenses, coalesce(stf.a, 0) staff, coalesce(pur.a, 0) purchases
        from days left join inc using (day) left join exp using (day) left join stf using (day) left join pur using (day)
      )
      select jsonb_build_object(
        'income', coalesce(sum(income), 0), 'expenses', coalesce(sum(expenses), 0), 'staff', coalesce(sum(staff), 0),
        'purchases', coalesce(sum(purchases), 0), 'profit', coalesce(sum(income - expenses - staff - purchases), 0),
        'by_day', coalesce(jsonb_agg(jsonb_build_object('day', day, 'income', income, 'expenses', expenses, 'staff', staff,
                                                        'purchases', purchases, 'profit', income - expenses - staff - purchases) order by day), '[]'::jsonb),
        'by_month', (select coalesce(jsonb_agg(m order by m->>'month'), '[]'::jsonb) from (
            select jsonb_build_object('month', to_char(day, 'YYYY-MM'), 'income', sum(income), 'expenses', sum(expenses), 'staff', sum(staff),
                                      'purchases', sum(purchases), 'profit', sum(income - expenses - staff - purchases)) m
            from rows_ group by to_char(day, 'YYYY-MM')) mm))
      from rows_),
    'cashflow', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'kind', a.kind,
        'opening', acc_balance(a.id, t0),
        'in', (select coalesce(sum(amount), 0) from acc_ledger where to_account = a.id and voided_at is null and at >= t0 and at < t1),
        'out', (select coalesce(sum(amount), 0) from acc_ledger where from_account = a.id and voided_at is null and at >= t0 and at < t1),
        'closing', acc_balance(a.id, t1)) order by a.sort) from acc_accounts a where a.shop_id = p_shop), '[]'::jsonb),
    'expenses_by_category', coalesce((select jsonb_agg(jsonb_build_object('category', e.category, 'name', coalesce(c.name, e.category), 'amount', e.a) order by e.a desc)
        from (select category, sum(amount) a from shop_expenses where shop_id = p_shop and voided_at is null and day between p_from and p_to group by 1) e
        left join acc_categories c on c.shop_id = p_shop and c.key = e.category), '[]'::jsonb),
    'top_customers', coalesce((select jsonb_agg(x order by (x->>'spent')::numeric desc) from (
        select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'visits', count(*), 'spent', sum(r.total)) x
        from receipts r join shop_customers c on c.id = r.customer_id
        where r.shop_id = p_shop and r.voided_at is null and r.created_at >= t0 and r.created_at < t1
        group by c.id order by sum(r.total) desc limit 10) y), '[]'::jsonb),
    'by_barber', coalesce((select jsonb_agg(jsonb_build_object('barber', b, 'invoices', n, 'total', a) order by a desc) from (
        select coalesce(nullif(barber, ''), 'من غير اسم') b, count(*) n, sum(total) a from receipts
        where shop_id = p_shop and voided_at is null and created_at >= t0 and created_at < t1 group by 1) x), '[]'::jsonb),
    'sales', shop_sales_report(p_shop, p_from, p_to));
end $$;

/** chain: the same books for every shop the owner has, side by side and in total. */
create or replace function acc_consolidated(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb;
begin
  if auth.uid() is null then raise exception 'لازم تسجل دخول الأول.' using errcode = 'P0001'; end if;
  if not exists (select 1 from shops where owner_id = auth.uid() and shop_tier(id) = 1) then
    raise exception 'الميزة دي في باقة «محل كبير». رقّي باقتك من «الاشتراك».' using errcode = 'P0001';
  end if;
  select jsonb_build_object('shops', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'pnl', acc_report(s.id, p_from, p_to)->'pnl') order by s.created_at), '[]'::jsonb))
  into res from shops s where s.owner_id = auth.uid() and s.deleted_at is null and shop_tier(s.id) <= 2;
  return res || jsonb_build_object(
    'income', (select coalesce(sum((x->'pnl'->>'income')::numeric), 0) from jsonb_array_elements(res->'shops') x),
    'expenses', (select coalesce(sum((x->'pnl'->>'expenses')::numeric + (x->'pnl'->>'staff')::numeric + (x->'pnl'->>'purchases')::numeric), 0) from jsonb_array_elements(res->'shops') x),
    'profit', (select coalesce(sum((x->'pnl'->>'profit')::numeric), 0) from jsonb_array_elements(res->'shops') x));
end $$;

-- The simple report (all tiers) leaves voided expenses out.
create or replace function shop_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb; owner_ boolean := is_shop_owner(p_shop);
begin
  perform require_staff(p_shop);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  with sales as (
    select (r.created_at at time zone 'Africa/Cairo')::date as day, r.source, r.total as amount, r.items, nullif(r.barber, '') as barber
    from receipts r
    where r.shop_id = p_shop and r.voided_at is null and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
    union all
    select (t.finished_at at time zone 'Africa/Cairo')::date, case when t.source = 'app' then 'app' else 'street' end,
           coalesce(t.paid_total, t.price),
           (select coalesce(jsonb_agg(jsonb_build_object('key', k, 'name', c.name)), '[]'::jsonb)
              from unnest(t.services) k join service_catalog c on c.key = k),
           (select ch.barber_name from chairs ch where ch.id = coalesce(t.chair_id, t.preferred_chair_id))
    from tickets t
    where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null
      and (t.finished_at at time zone 'Africa/Cairo')::date between p_from and p_to
      -- any invoice, live or voided: the money is the live invoice's, or none if it was voided and not billed again
      and not exists (select 1 from receipts r where r.ticket_id = t.id)
  ), exp as (
    select category, sum(amount)::int a from shop_expenses where shop_id = p_shop and voided_at is null and day between p_from and p_to group by category
  )
  select jsonb_build_object(
    'customers', (select count(*) from sales),
    'income', (select coalesce(sum(amount), 0) from sales),
    'expenses', case when owner_ then (select coalesce(sum(a), 0) from exp) end,
    'profit', case when owner_ then (select coalesce(sum(amount), 0) from sales) - (select coalesce(sum(a), 0) from exp) end,
    'expense_by_category', case when owner_ then coalesce((select jsonb_object_agg(category, a) from exp), '{}'::jsonb) end,
    'no_shows', (select count(*) from tickets t where t.shop_id = p_shop and t.status = 'no_show'
                   and (coalesce(t.called_at, t.created_at) at time zone 'Africa/Cairo')::date between p_from and p_to),
    'app_bookings', (select count(*) from tickets t where t.shop_id = p_shop and t.source = 'app'
                       and t.status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show')
                       and (t.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
    'by_source', coalesce((select jsonb_object_agg(source, jsonb_build_object('n', n, 'amount', a))
                           from (select source, count(*) n, sum(amount) a from sales group by source) x), '{}'::jsonb),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'n', n, 'amount', a) order by day)
                        from (select day, count(*) n, sum(amount) a from sales group by day) x), '[]'::jsonb),
    'by_barber', coalesce((select jsonb_agg(jsonb_build_object('barber', b, 'n', n, 'amount', a) order by a desc)
                           from (select coalesce(barber, 'من غير اسم') b, count(*) n, sum(amount) a from sales group by 1) x), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'n', n) order by n desc)
                     from (select i->>'name' as name, count(*) n from sales, jsonb_array_elements(items) i
                           group by i->>'name' order by count(*) desc limit 5) x), '[]'::jsonb)
  ) into res;
  return res;
end $$;

-- internal helpers: not callable from the browser
do $$
declare f text;
begin
  foreach f in array array['acc_ensure(uuid)', 'acc_account_for(uuid, text)', 'acc_balance(uuid, timestamp with time zone)',
                           'acc_no_delete()', 'acc_on_receipt()', 'acc_on_expense()', 'acc_run_recurring(uuid)',
                           'acc_cash_moves(uuid, timestamp with time zone, timestamp with time zone)', 'acc_supplier_due(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
