-- Phase 09, the rest (master plan R14.2 – R14.6, R14.9, R15.1 – R15.4, R16.2, R16.3, R16.6):
--
-- Sale lines (pos_sell):
--  * R14.4 a line may carry its own price (service, product, drink). Only the owner, a manager or the admin may
--    sell at a price other than the list price; each change is written to the activity log (receipt.price).
--  * R14.5 a discount per line (amount; the desk turns a % into an amount), on top of the invoice discount.
--    A line given away in full needs a reason (free_reason). Roles other than owner / manager are capped at
--    acc_settings.max_discount_pct of the invoice (100 = no cap). Shop promo codes (shop_promos): % or amount,
--    an expiry date, an optional use limit, on / off.
--  * R14.3 a worker per line (one of the shop's chair names).
--  * R14.9 a tip (receipts.tip) is kept apart from revenue: it is not in the total, and it enters the money
--    account as a 'tip' ledger row (the drawer holds it).
--  * R14.6 «تاني» may name one of the shop's own money accounts (bank, custom): receipts.account_id, pay_label.
-- Numbers and printing:
--  * R15.1 one invoice number sequence per business (all the owner's shops), taken under a row lock
--    (business_counters); a trigger numbers every new invoice. It starts after the highest number in use.
--  * R15.2, R15.3 the shop's receipt settings: header, address, closing message, paper (58 / 80 mm / A4).
--  * R15.4 every print or PDF of an invoice is logged (receipt.print); the desk shows the reprint count.
-- Accounts:
--  * R16.2 an expense may carry a photo of its bill; a recurring expense is added for review (review_pending)
--    and the owner confirms or corrects it.
--  * R16.3 acc_report gains a summary: sales, cost of goods sold, gross profit, expenses, staff, net profit,
--    expenses waiting for review, money received, debts still open.
--  * R16.6 the owner closes a period (until a past day): nothing dated in it can be added, voided or changed;
--    corrections are new entries dated today. Reopening needs a reason. Both are logged.

-- ============================================================ columns and tables
alter table shop_items add column if not exists barcode text check (barcode is null or barcode ~ '^[0-9A-Za-z-]{4,32}$');
create unique index if not exists shop_items_barcode on shop_items (shop_id, barcode) where barcode is not null;

alter table acc_settings add column if not exists max_discount_pct int not null default 100 check (max_discount_pct between 0 and 100);
alter table acc_settings add column if not exists receipt_footer text not null default '' check (length(receipt_footer) <= 120);
alter table acc_settings add column if not exists receipt_address text not null default '' check (length(receipt_address) <= 120);
alter table acc_settings add column if not exists paper text not null default '80' check (paper in ('58', '80', 'a4'));

alter table receipts add column if not exists tip int not null default 0 check (tip between 0 and 100000);
alter table receipts add column if not exists account_id uuid references acc_accounts (id);
alter table receipts add column if not exists pay_label text not null default '' check (length(pay_label) <= 40);
alter table receipts add column if not exists promo text;

alter table shop_expenses add column if not exists attachment_url text
  check (attachment_url is null or attachment_url ~ '^https://[a-z0-9.-]+/storage/v1/object/public/shop-photos/');
alter table shop_expenses add column if not exists review_pending boolean not null default false;

alter table acc_ledger drop constraint if exists acc_ledger_kind_check;
alter table acc_ledger add constraint acc_ledger_kind_check
  check (kind in ('sale', 'expense', 'transfer', 'supplier_payment', 'staff_payout', 'opening', 'adjust', 'refund', 'tip'));

create table if not exists shop_promos (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9-]{3,20}$'),
  kind text not null check (kind in ('pct', 'amount')),
  value int not null check (value between 1 and 100000),
  expires_at timestamptz not null,
  max_uses int check (max_uses is null or max_uses between 1 and 100000),
  used int not null default 0,
  active boolean not null default true,
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  unique (shop_id, code),
  check (kind <> 'pct' or value <= 100)
);
alter table shop_promos enable row level security;   -- through the functions only

create table if not exists business_counters (
  owner_id uuid primary key references profiles (id) on delete cascade,
  next_no int not null check (next_no >= 1)
);
alter table business_counters enable row level security;
revoke all on business_counters from public, anon, authenticated;

create table if not exists acc_period_closes (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  until date not null,
  note text not null default '' check (length(note) <= 200),
  closed_by uuid references profiles (id),
  closed_at timestamptz not null default now(),
  reopened_by uuid references profiles (id),
  reopened_at timestamptz,
  reopen_reason text check (reopen_reason is null or length(reopen_reason) <= 200)
);
create index if not exists acc_period_closes_shop on acc_period_closes (shop_id, closed_at desc);
alter table acc_period_closes enable row level security;

-- ============================================================ R15.1 one number sequence per business
create or replace function business_next_no(p_shop uuid) returns int
language plpgsql security definer set search_path = public as $$
declare o uuid; n int;
begin
  select owner_id into o from shops where id = p_shop;
  if o is null then
    update shops set next_receipt_no = next_receipt_no + 1 where id = p_shop returning next_receipt_no - 1 into n;
    return n;
  end if;
  insert into business_counters (owner_id, next_no)
  select o, coalesce(max(r.no), 0) + 1 from receipts r join shops s on s.id = r.shop_id where s.owner_id = o
  on conflict (owner_id) do nothing;
  update business_counters set next_no = next_no + 1 where owner_id = o returning next_no - 1 into n;
  -- never below what a shop already used (an old shop of the owner, numbers written before this migration)
  if exists (select 1 from receipts where shop_id = p_shop and no >= n) then
    select max(no) + 1 into n from receipts where shop_id = p_shop;
    update business_counters set next_no = n + 1 where owner_id = o;
  end if;
  return n;
end $$;

create or replace function receipts_business_no() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.no := business_next_no(new.shop_id);
  return new;
end $$;
drop trigger if exists receipts_business_no on receipts;
create trigger receipts_business_no before insert on receipts for each row execute function receipts_business_no();

-- ============================================================ R16.6 closed periods
create or replace function acc_closed_until(p_shop uuid) returns date
language sql stable security definer set search_path = public as $$
  select max(until) from acc_period_closes where shop_id = p_shop and reopened_at is null
$$;

create or replace function acc_period_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare d date; u date; r record;
begin
  if tg_op = 'INSERT' then r := new; else r := old; end if;
  u := acc_closed_until(r.shop_id);
  if u is null then return new; end if;
  -- each table keeps its date in its own column; a statement is only planned when it runs
  if tg_table_name in ('shop_expenses', 'acc_purchases') then
    d := r.day;
  elsif tg_table_name = 'acc_ledger' then
    d := (r.at at time zone 'Africa/Cairo')::date;
  else
    d := (r.created_at at time zone 'Africa/Cairo')::date;
  end if;
  if d <= u then
    raise exception 'الفترة لحد % اتقفلت. أي تصحيح يتسجل بتاريخ النهارده.', to_char(u, 'YYYY-MM-DD') using errcode = 'P0001', hint = 'period_closed';
  end if;
  -- an insert or an update may not move a row into the closed period either
  if tg_op = 'UPDATE' then
    if tg_table_name in ('shop_expenses', 'acc_purchases') and new.day <= u then
      raise exception 'الفترة لحد % اتقفلت.', to_char(u, 'YYYY-MM-DD') using errcode = 'P0001', hint = 'period_closed';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists receipts_period_guard on receipts;
create trigger receipts_period_guard before update of voided_at, items, total, discount on receipts
  for each row when (old.voided_at is null) execute function acc_period_guard();
drop trigger if exists shop_expenses_period_guard on shop_expenses;
create trigger shop_expenses_period_guard before insert or update on shop_expenses for each row execute function acc_period_guard();
drop trigger if exists acc_ledger_period_guard on acc_ledger;
create trigger acc_ledger_period_guard before insert or update on acc_ledger for each row execute function acc_period_guard();
drop trigger if exists acc_purchases_period_guard on acc_purchases;
create trigger acc_purchases_period_guard before insert or update on acc_purchases for each row execute function acc_period_guard();
drop trigger if exists acc_staff_moves_period_guard on acc_staff_moves;
create trigger acc_staff_moves_period_guard before insert or update on acc_staff_moves for each row execute function acc_period_guard();

/** Owner: close every day up to p_until (a past day). */
create or replace function acc_close_period(p_shop uuid, p_until date, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare cur date;
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  if p_until is null or p_until >= (now() at time zone 'Africa/Cairo')::date then
    raise exception 'اقفل لحد إمبارح بالكتير.' using errcode = 'P0001';
  end if;
  cur := acc_closed_until(p_shop);
  if cur is not null and p_until <= cur then raise exception 'الفترة دي مقفولة أصلًا.' using errcode = 'P0001'; end if;
  insert into acc_period_closes (shop_id, until, note, closed_by) values (p_shop, p_until, left(trim(coalesce(p_note, '')), 200), auth.uid());
  perform audit_write(p_shop, 'period.close', 'acc_period_closes', p_until::text, null, jsonb_build_object('until', p_until), left(trim(coalesce(p_note, '')), 200));
  return acc_periods(p_shop);
end $$;

/** Owner: reopen the last close, with a reason. */
create or replace function acc_reopen_period(p_shop uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c acc_period_closes;
begin
  perform require_owner(p_shop);
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'اكتب سبب الفتح.' using errcode = 'P0001'; end if;
  select * into c from acc_period_closes where shop_id = p_shop and reopened_at is null order by until desc limit 1 for update;
  if c.id is null then raise exception 'مفيش فترة مقفولة.' using errcode = 'P0001'; end if;
  update acc_period_closes set reopened_at = now(), reopened_by = auth.uid(), reopen_reason = left(trim(p_reason), 200) where id = c.id;
  perform audit_write(p_shop, 'period.reopen', 'acc_period_closes', c.until::text, jsonb_build_object('until', c.until), null, left(trim(p_reason), 200));
  return acc_periods(p_shop);
end $$;

create or replace function acc_periods(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_shop_perm(p_shop, 'money');
  return jsonb_build_object('closed_until', acc_closed_until(p_shop),
    'history', coalesce((select jsonb_agg(jsonb_build_object('until', c.until, 'note', c.note, 'closed_at', c.closed_at,
        'closed_by', (select full_name from profiles where id = c.closed_by), 'reopened_at', c.reopened_at,
        'reopen_reason', c.reopen_reason) order by c.closed_at desc)
      from (select * from acc_period_closes where shop_id = p_shop order by closed_at desc limit 20) c), '[]'::jsonb));
end $$;

-- ============================================================ R14.5 shop promo codes
create or replace function shop_promo_save(p_shop uuid, p_code text, p_kind text, p_value int, p_expires timestamptz, p_max_uses int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c text := upper(trim(coalesce(p_code, ''))); x shop_promos;
begin
  perform require_owner(p_shop);
  if c !~ '^[A-Z0-9-]{3,20}$' then raise exception 'الكود من ٣ لـ ٢٠ حرف إنجليزي أو رقم.' using errcode = 'P0001'; end if;
  if p_kind not in ('pct', 'amount') then raise exception 'اختار نسبة أو مبلغ.' using errcode = 'P0001'; end if;
  if p_value is null or p_value < 1 or (p_kind = 'pct' and p_value > 100) or p_value > 100000 then raise exception 'القيمة مش مظبوطة.' using errcode = 'P0001'; end if;
  if p_expires is null or p_expires <= now() then raise exception 'اختار تاريخ انتهاء جاي.' using errcode = 'P0001'; end if;
  if p_max_uses is not null and p_max_uses not between 1 and 100000 then raise exception 'عدد المرات مش مظبوط.' using errcode = 'P0001'; end if;
  insert into shop_promos (shop_id, code, kind, value, expires_at, max_uses, created_by)
  values (p_shop, c, p_kind, p_value, p_expires, p_max_uses, auth.uid())
  on conflict (shop_id, code) do update set kind = excluded.kind, value = excluded.value, expires_at = excluded.expires_at,
    max_uses = excluded.max_uses, active = true
  returning * into x;
  return to_jsonb(x);
end $$;

create or replace function shop_promo_set_active(p_shop uuid, p_code text, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  update shop_promos set active = coalesce(p_active, false) where shop_id = p_shop and code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'الكود ده مش موجود.' using errcode = 'P0001'; end if;
end $$;

create or replace function shop_promos_list(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_shop_perm(p_shop, 'pos');
  return coalesce((select jsonb_agg(to_jsonb(p) - 'created_by' order by p.created_at desc) from shop_promos p where p.shop_id = p_shop), '[]'::jsonb);
end $$;

-- ============================================================ R14.6 the shop's own accounts at the till
create or replace function pos_accounts(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_shop_perm(p_shop, 'pos');
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'kind', a.kind) order by a.sort)
    from acc_accounts a where a.shop_id = p_shop and a.active and a.kind in ('bank', 'custom', 'instapay')), '[]'::jsonb);
end $$;

-- ============================================================ R14.2 barcodes
create or replace function shop_item_set_barcode(p_item uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i shop_items; c text := nullif(trim(coalesce(p_code, '')), '');
begin
  select * into i from shop_items where id = p_item;
  if i.id is null then raise exception 'الصنف ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(i.shop_id);
  if c is not null and c !~ '^[0-9A-Za-z-]{4,32}$' then raise exception 'الباركود من ٤ لـ ٣٢ رقم أو حرف.' using errcode = 'P0001'; end if;
  if c is not null and exists (select 1 from shop_items where shop_id = i.shop_id and barcode = c and id <> i.id) then
    raise exception 'الباركود ده على صنف تاني.' using errcode = 'P0001';
  end if;
  update shop_items set barcode = c where id = i.id returning * into i;
  return item_json(i, true);
end $$;

/** The till: the item with this barcode (staff). */
create or replace function shop_item_by_barcode(p_shop uuid, p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare i shop_items;
begin
  perform require_shop_perm(p_shop, 'pos');
  select * into i from shop_items where shop_id = p_shop and barcode = trim(coalesce(p_code, '')) and active;
  if i.id is null then return null; end if;
  return item_json(i, is_shop_owner(p_shop));
end $$;

-- live version: 20261204000000_pos; adds the barcode
create or replace function item_json(i shop_items, p_owner boolean) returns jsonb language sql stable as $$
  select jsonb_build_object('id', i.id, 'kind', i.kind, 'name', i.name, 'description', i.description, 'category', i.category,
    'photo_url', i.photo_url, 'cost', case when p_owner then i.cost end, 'price', i.price, 'track_stock', i.track_stock,
    'stock', i.stock, 'low_stock', i.low_stock, 'active', i.active,
    'low', i.track_stock and i.stock <= i.low_stock, 'barcode', i.barcode)
$$;

-- ============================================================ R15.2 – R15.4 receipt settings and print log
create or replace function acc_receipt_set(p_shop uuid, p_header text, p_address text, p_footer text, p_paper text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if coalesce(p_paper, '') not in ('58', '80', 'a4') then raise exception 'اختار مقاس الورق.' using errcode = 'P0001'; end if;
  insert into acc_settings (shop_id, receipt_header, receipt_address, receipt_footer, paper, updated_by)
  values (p_shop, left(trim(coalesce(p_header, '')), 120), left(trim(coalesce(p_address, '')), 120), left(trim(coalesce(p_footer, '')), 120), p_paper, auth.uid())
  on conflict (shop_id) do update set receipt_header = excluded.receipt_header, receipt_address = excluded.receipt_address,
    receipt_footer = excluded.receipt_footer, paper = excluded.paper, updated_by = excluded.updated_by, updated_at = now();
  return acc_settings_get(p_shop);
end $$;

/** Owner: the most a role other than owner / manager may take off an invoice, in % (100 = no cap). */
create or replace function acc_set_discount_limit(p_shop uuid, p_pct int) returns int
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if p_pct is null or p_pct not between 0 and 100 then raise exception 'النسبة من 0 لـ 100.' using errcode = 'P0001'; end if;
  insert into acc_settings (shop_id, max_discount_pct, updated_by) values (p_shop, p_pct, auth.uid())
  on conflict (shop_id) do update set max_discount_pct = excluded.max_discount_pct, updated_by = excluded.updated_by, updated_at = now();
  return p_pct;
end $$;

-- live version: 20261212000000_accounting; adds the receipt settings, the limits and the closed period
create or replace function acc_settings_get(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare st acc_settings;
begin
  perform require_staff(p_shop);
  select * into st from acc_settings where shop_id = p_shop;
  return jsonb_build_object('tax_pct', coalesce(st.tax_pct, 0), 'service_pct', coalesce(st.service_pct, 0),
    'decimals', coalesce(st.decimals, 0), 'receipt_header', coalesce(st.receipt_header, ''),
    'hide_cards', to_jsonb(coalesce(st.hide_cards, '{}')), 'tier', shop_tier(p_shop),
    'receipt_address', coalesce(st.receipt_address, ''), 'receipt_footer', coalesce(st.receipt_footer, ''),
    'paper', coalesce(st.paper, '80'), 'max_discount_pct', coalesce(st.max_discount_pct, 100),
    'credit_limit', coalesce(st.credit_limit, 0), 'closed_until', acc_closed_until(p_shop),
    'free_hand', shop_role(p_shop) in ('owner', 'admin', 'manager'));
end $$;

/** Log a print or PDF of an invoice (R15.4); returns how many times it was printed. */
create or replace function pos_print_log(p_receipt uuid, p_kind text default 'print') returns int
language plpgsql security definer set search_path = public as $$
declare r receipts;
begin
  select * into r from receipts where id = p_receipt;
  if r.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_staff(r.shop_id);
  perform audit_write(r.shop_id, 'receipt.print', 'receipts', r.id::text, null,
                      jsonb_build_object('no', r.no, 'as', case when p_kind = 'pdf' then 'pdf' else 'print' end), '');
  return (select count(*)::int from audit_log where shop_id = r.shop_id and action = 'receipt.print' and entity_id = r.id::text);
end $$;

-- ============================================================ R16.2 expenses: a photo of the bill, review of recurring ones
create or replace function acc_expense_attach(p_expense uuid, p_url text) returns void
language plpgsql security definer set search_path = public as $$
declare e shop_expenses;
begin
  select * into e from shop_expenses where id = p_expense;
  if e.id is null then raise exception 'المصروف ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(e.shop_id);
  if p_url is not null and (length(p_url) > 500 or p_url !~ '^https://[a-z0-9.-]+/storage/v1/object/public/shop-photos/') then
    raise exception 'ارفع صورة الفاتورة الأول.' using errcode = 'P0001';
  end if;
  update shop_expenses set attachment_url = p_url where id = e.id;
end $$;

/** Owner: confirm a recurring expense, or correct its amount first. */
create or replace function acc_expense_review(p_expense uuid, p_amount int default null) returns void
language plpgsql security definer set search_path = public as $$
declare e shop_expenses;
begin
  select * into e from shop_expenses where id = p_expense for update;
  if e.id is null then raise exception 'المصروف ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(e.shop_id);
  if p_amount is not null and p_amount not between 1 and 10000000 then raise exception 'اكتب المبلغ بالجنيه.' using errcode = 'P0001'; end if;
  update shop_expenses set review_pending = false, amount = coalesce(p_amount, amount) where id = e.id;
end $$;

-- live version: 20261212000000_accounting; a recurring expense waits for the owner's review
create or replace function acc_run_recurring(p_shop uuid) returns int
language plpgsql security definer set search_path = public as $$
declare r acc_recurring; mk text := month_key(now()); today int := extract(day from now() at time zone 'Africa/Cairo')::int; n int := 0;
begin
  for r in select * from acc_recurring where shop_id = p_shop and active and day <= today and last_month is distinct from mk for update loop
    insert into shop_expenses (shop_id, day, category, amount, note, created_by, account_id, recurring_id, review_pending)
    values (p_shop, greatest((date_trunc('month', now() at time zone 'Africa/Cairo') + make_interval(days => r.day - 1))::date,
                             coalesce(acc_closed_until(p_shop) + 1, '-infinity'::date)),
            r.category, r.amount, left(coalesce(nullif(r.note, ''), 'مصروف شهري'), 120), r.created_by, r.account_id, r.id, true);
    update acc_recurring set last_month = mk where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ============================================================ the money trigger: own account, tips
-- live version: 20261212000154_pos_returns_and_edits; a chosen account (R14.6) and the tip (R14.9)
create or replace function acc_on_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
declare pp jsonb; acc uuid;
begin
  if tg_op = 'INSERT' then
    perform acc_ensure(new.shop_id);
    acc := coalesce(new.account_id, acc_account_for(new.shop_id, new.pay_method));
    if new.kind = 'return' and new.total < 0 then
      insert into acc_ledger (shop_id, at, kind, amount, from_account, receipt_id, note, created_by)
      values (new.shop_id, new.created_at, 'refund', -new.total, acc, new.id, 'مرتجع #' || new.no, new.created_by);
    elsif new.total > 0 and new.pay_method = 'split' and new.payments is not null then
      for pp in select * from jsonb_array_elements(new.payments) loop
        insert into acc_ledger (shop_id, at, kind, amount, to_account, receipt_id, note, created_by)
        values (new.shop_id, new.created_at, 'sale', (pp->>'amount')::int, acc_account_for(new.shop_id, pp->>'method'), new.id,
                'فاتورة #' || new.no || ' (جزء)', new.created_by);
      end loop;
    elsif new.total > 0 and new.pay_method <> 'credit' then
      insert into acc_ledger (shop_id, at, kind, amount, to_account, receipt_id, note, created_by)
      values (new.shop_id, new.created_at, 'sale', new.total, acc, new.id, 'فاتورة #' || new.no, new.created_by);
    end if;
    if new.tip > 0 then
      insert into acc_ledger (shop_id, at, kind, amount, to_account, receipt_id, note, created_by)
      values (new.shop_id, new.created_at, 'tip', new.tip,
              coalesce(new.account_id, acc_account_for(new.shop_id, case when new.pay_method in ('split', 'credit') then 'cash' else new.pay_method end)),
              new.id, 'بقشيش فاتورة #' || new.no, new.created_by);
    end if;
  elsif new.voided_at is not null and old.voided_at is null then
    update acc_ledger set voided_at = new.voided_at, voided_by = new.voided_by, void_reason = 'الفاتورة اتلغت'
      where receipt_id = new.id and voided_at is null;
  end if;
  return new;
end $$;

drop function if exists pos_sell(uuid, text, jsonb, int, text, uuid, text, text, text, uuid, text, text, jsonb);

-- live version: 20261212000153_pos_split_and_credit; line price / discount / worker, promo code, tip, own account
create or replace function pos_sell(p_shop uuid, p_key text, p_lines jsonb, p_discount int default 0, p_pay text default 'cash',
                                    p_customer uuid default null, p_name text default '', p_phone text default null,
                                    p_source text default null, p_ticket uuid default null, p_barber text default '', p_note text default '',
                                    p_payments jsonb default null, p_tip int default 0, p_account uuid default null,
                                    p_promo text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; r receipts; t tickets; it jsonb; ln jsonb; clean jsonb := '[]'::jsonb; sub int := 0; no_ int; ph text;
        q int; pr int; nm text; k_ text; i shop_items; c shop_customers; src text; cust uuid; tkt_keys text[] := '{}';
        left_keys text[] := '{}'; left_amt int := 0; cur_sum int := 0; bp int; pos_ int; gift int;
        pays jsonb := null; pp jsonb; psum int := 0; lim int; owed int;
        st acc_settings; free_hand boolean; pr2 int; ld int; ldsum int := 0; wk text; overrides jsonb := '[]'::jsonb;
        pm shop_promos; pdisc int := 0; acct acc_accounts;
begin
  perform require_shop_perm(p_shop, 'pos');   -- R26: roles without «pos» (the accountant) don't sell
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{8,64}$' then raise exception 'مفتاح البيع مش مظبوط.' using errcode = 'P0001'; end if;
  select * into r from receipts where shop_id = p_shop and idem_key = p_key;
  if r.id is not null then return to_jsonb(r) || jsonb_build_object('shop_name', (select name from shops where id = p_shop), 'repeat', true); end if;
  select * into s from shops where id = p_shop for update;   -- one sale at a time per shop
  select * into r from receipts where shop_id = p_shop and idem_key = p_key;
  if r.id is not null then return to_jsonb(r) || jsonb_build_object('shop_name', s.name, 'shop_area', s.area, 'repeat', true); end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'السلة فاضية.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lines) > 40 then raise exception 'الفاتورة فيها حاجات كتير.' using errcode = 'P0001'; end if;
  select * into st from acc_settings where shop_id = p_shop;
  free_hand := shop_role(p_shop) in ('owner', 'admin', 'manager');
  if coalesce(p_tip, 0) not between 0 and 100000 then raise exception 'البقشيش مش مظبوط.' using errcode = 'P0001'; end if;
  if coalesce(p_pay, 'cash') not in ('cash', 'card', 'wallet', 'vodafone_cash', 'instapay', 'other', 'split', 'credit') then
    raise exception 'طريقة دفع مش مظبوطة.' using errcode = 'P0001';
  end if;

  if p_ticket is not null then
    select * into t from tickets where id = p_ticket and shop_id = p_shop for update;
    if t.id is null then raise exception 'الحجز ده مش في محلك.' using errcode = 'P0001'; end if;
    if exists (select 1 from receipts where ticket_id = p_ticket and voided_at is null) then
      raise exception 'الحجز ده اتعمله فاتورة قبل كده.' using errcode = 'P0001';
    end if;
    if t.status not in ('queued', 'called', 'serving', 'done', 'paid') then
      raise exception 'الحجز ده مش جاهز للحساب.' using errcode = 'P0001';
    end if;
    tkt_keys := t.services;
    left_keys := coalesce(t.services, '{}');
    left_amt := greatest(coalesce(t.price, 0), 0);
    select coalesce(sum(svc_price(s, k)), 0) into cur_sum from unnest(left_keys) k;
  end if;

  for it in select * from jsonb_array_elements(p_lines) loop
    k_ := coalesce(it->>'kind', 'service');
    if it->>'qty' is not null and (it->>'qty') !~ '^[0-9]{1,2}$' then raise exception 'الكمية من 1 لـ 99.' using errcode = 'P0001'; end if;
    q := coalesce((it->>'qty')::int, 1);
    if q not between 1 and 99 then raise exception 'الكمية من 1 لـ 99.' using errcode = 'P0001'; end if;
    if k_ = 'service' then
      if not exists (select 1 from service_catalog where key = it->>'key' and (shop_id is null or shop_id = p_shop)) then
        raise exception 'خدمة مش معروفة.' using errcode = 'P0001';
      end if;
      if not svc_offered(p_shop, it->>'key') and not ((it->>'key') = any (tkt_keys)) then
        raise exception 'الخدمة دي مش متاحة في المحل.' using errcode = 'P0001';
      end if;
      nm := (select name from service_catalog where key = it->>'key');
      pr := svc_price(s, it->>'key');
      pos_ := array_position(left_keys, it->>'key');
      if pos_ is not null then
        -- one unit from the booking, at its share of the booked price
        bp := case when cardinality(left_keys) = 1 then left_amt
                   when cur_sum > 0 then least(left_amt, round(pr::numeric * t.price / cur_sum)::int)
                   else 0 end;
        left_amt := left_amt - bp;
        left_keys := left_keys[1:pos_ - 1] || left_keys[pos_ + 1:];
        clean := clean || jsonb_build_array(jsonb_build_object('kind', 'service', 'key', it->>'key', 'name', nm, 'price', bp, 'qty', 1, 'total', bp, 'booked', true));
        sub := sub + bp;
        q := q - 1;
        continue when q = 0;
      end if;
      ln := jsonb_build_object('kind', 'service', 'key', it->>'key', 'name', nm, 'price', pr, 'qty', q, 'total', pr * q);
    elsif k_ in ('product', 'drink') then
      if coalesce(it->>'item_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'صنف مش معروف.' using errcode = 'P0001'; end if;
      select * into i from shop_items where id = (it->>'item_id')::uuid and shop_id = p_shop and kind = k_ for update;
      if i.id is null then raise exception 'صنف مش معروف.' using errcode = 'P0001'; end if;
      if not i.active then raise exception '«%» مش متاح دلوقتي.', i.name using errcode = 'P0001'; end if;
      if i.track_stock then
        if i.stock < q then raise exception 'المخزون مش مكفي: «%» فاضل منه %.', i.name, i.stock using errcode = 'P0001'; end if;
        update shop_items set stock = stock - q where id = i.id returning * into i;
      end if;
      pr := i.price;
      ln := jsonb_build_object('kind', i.kind, 'item_id', i.id, 'name', i.name, 'price', pr, 'qty', q, 'total', pr * q,
                               'stock_after', case when i.track_stock then i.stock end);
    elsif k_ = 'custom' then
      nm := left(nullif(trim(coalesce(it->>'name', '')), ''), 40);
      if nm is null then raise exception 'اكتب اسم الحاجة.' using errcode = 'P0001'; end if;
      if coalesce(it->>'price', '') !~ '^[0-9]{1,6}$' then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
      pr := (it->>'price')::int;
      if pr is null or pr not between 0 and 100000 then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
      ln := jsonb_build_object('kind', 'custom', 'name', nm, 'price', pr, 'qty', q, 'total', pr * q);
    else
      raise exception 'نوع مش معروف.' using errcode = 'P0001';
    end if;
    -- R14.4 its own price (owner / manager), logged
    if k_ <> 'custom' and it ? 'price' and (it->>'price') is not null then
      if (it->>'price') !~ '^[0-9]{1,6}$' or (it->>'price')::int > 100000 then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
      pr2 := (it->>'price')::int;
      if pr2 <> pr then
        if not free_hand then raise exception 'تغيير السعر لصاحب المحل أو المدير بس.' using errcode = 'P0001', hint = 'role_denied'; end if;
        overrides := overrides || jsonb_build_array(jsonb_build_object('name', ln->>'name', 'list_price', pr, 'price', pr2, 'qty', q));
        ln := ln || jsonb_build_object('price', pr2, 'total', pr2 * q, 'list_price', pr);
        pr := pr2;
      end if;
    end if;
    -- R14.5 a discount on the line; a line given away needs a reason
    if it ? 'disc' and (it->>'disc') is not null then
      if (it->>'disc') !~ '^[0-9]{1,6}$' or (it->>'disc')::int > pr * q then raise exception 'خصم السطر أكبر من سعره.' using errcode = 'P0001'; end if;
      ld := (it->>'disc')::int;
      if ld > 0 and ld = pr * q and length(trim(coalesce(it->>'free_reason', ''))) < 2 then
        raise exception '«%» ببلاش؟ اكتب السبب.', ln->>'name' using errcode = 'P0001';
      end if;
      if ld > 0 then
        ln := ln || jsonb_build_object('disc', ld) || case when ld = pr * q then jsonb_build_object('free_reason', left(trim(it->>'free_reason'), 80)) else '{}'::jsonb end;
        ldsum := ldsum + ld;
      end if;
    end if;
    -- R14.3 the worker who did this line
    wk := nullif(trim(coalesce(it->>'worker', '')), '');
    if wk is not null then
      if not exists (select 1 from chairs where shop_id = p_shop and barber_name = wk) then raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001'; end if;
      ln := ln || jsonb_build_object('worker', left(wk, 60));
    end if;
    clean := clean || jsonb_build_array(ln);
    sub := sub + pr * q;
  end loop;
  if sub > 1000000 then raise exception 'الحساب كبير أوي.' using errcode = 'P0001'; end if;
  if coalesce(p_discount, 0) < 0 then raise exception 'الخصم مش مظبوط.' using errcode = 'P0001'; end if;
  -- R14.5 a shop promo code
  if nullif(trim(coalesce(p_promo, '')), '') is not null then
    select * into pm from shop_promos where shop_id = p_shop and code = upper(trim(p_promo)) for update;
    if pm.id is null or not pm.active or pm.expires_at <= now() or (pm.max_uses is not null and pm.used >= pm.max_uses) then
      raise exception 'الكود ده مش شغال.' using errcode = 'P0001';
    end if;
    pdisc := case when pm.kind = 'pct' then floor((sub - ldsum - coalesce(p_discount, 0)) * pm.value / 100.0)::int
                  else least(pm.value, sub - ldsum - coalesce(p_discount, 0)) end;
    update shop_promos set used = used + 1 where id = pm.id;
  end if;
  p_discount := coalesce(p_discount, 0) + ldsum + greatest(pdisc, 0);
  if p_discount > sub then raise exception 'الخصم أكبر من الحساب.' using errcode = 'P0001'; end if;
  -- R14.5 the staff cap (owner / manager are not capped; a promo code is the owner's own offer)
  if not free_hand and (p_discount - greatest(pdisc, 0)) * 100 > sub * coalesce(st.max_discount_pct, 100) then
    raise exception 'أقصى خصم مسموح لك % في المية. كلّم صاحب المحل.', coalesce(st.max_discount_pct, 100) using errcode = 'P0001', hint = 'role_denied';
  end if;

  -- Apply the first service only once, using its line price from the booking.
  if t.id is not null and (t.loyalty_reward or (t.status in ('queued', 'called', 'serving') and loyalty_free_next(t.shop_id, t.customer_id))) then
    select (line->>'price')::int into gift from jsonb_array_elements(clean) with ordinality items(line, ord)
    where line->>'kind' = 'service' and (coalesce(cardinality(t.services), 0) = 0
      or (line->>'key' = t.services[1] and line->>'booked' = 'true')) order by ord limit 1;
    p_discount := greatest(coalesce(p_discount, 0), coalesce(gift, 0));
  end if;

  -- the customer: picked from the book, or found / added by phone
  ph := clean_phone(p_phone);
  if p_customer is not null then
    select * into c from shop_customers where id = p_customer and shop_id = p_shop;
    if c.id is null then raise exception 'الزبون ده مش في دفترك.' using errcode = 'P0001'; end if;
  elsif ph is not null then
    select * into c from shop_customers where shop_id = p_shop and phone = ph;
    if c.id is null then
      insert into shop_customers (shop_id, name, phone) values (p_shop, left(trim(coalesce(p_name, '')), 60), ph) returning * into c;
    end if;
  elsif t.id is not null and coalesce(t.phone, (select phone from profiles where id = t.customer_id)) is not null then
    ph := clean_phone(coalesce(t.phone, (select phone from profiles where id = t.customer_id)));
    select * into c from shop_customers where shop_id = p_shop and phone = ph;
    if c.id is null then insert into shop_customers (shop_id, name, phone) values (p_shop, left(t.name, 60), ph) returning * into c; end if;
  end if;
  cust := c.id;

  -- R14.7 split: the full total across two to four methods (no credit inside a split)
  if p_pay = 'split' then
    if p_payments is null or jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) not between 2 and 4 then
      raise exception 'قسّم الحساب على طريقتين لحد ٤.' using errcode = 'P0001';
    end if;
    pays := '[]'::jsonb;
    for pp in select * from jsonb_array_elements(p_payments) loop
      if coalesce(pp->>'method', '') not in ('cash', 'card', 'wallet', 'vodafone_cash', 'instapay', 'other') then
        raise exception 'طريقة دفع مش مظبوطة.' using errcode = 'P0001';
      end if;
      if coalesce(pp->>'amount', '') !~ '^[0-9]{1,7}$' or (pp->>'amount')::int <= 0 then
        raise exception 'كل جزء لازم يبقى مبلغ أكبر من صفر.' using errcode = 'P0001';
      end if;
      pays := pays || jsonb_build_array(jsonb_build_object('method', pp->>'method', 'amount', (pp->>'amount')::int));
      psum := psum + (pp->>'amount')::int;
    end loop;
    if psum <> sub - coalesce(p_discount, 0) then
      raise exception 'مجموع الأجزاء (%) لازم يساوي الحساب (%).', psum, sub - coalesce(p_discount, 0) using errcode = 'P0001';
    end if;
  end if;

  -- R14.6 one of the shop's own accounts (bank, custom)
  if p_account is not null then
    if p_pay in ('split', 'credit') then raise exception 'الحساب بيتختار مع طريقة دفع واحدة.' using errcode = 'P0001'; end if;
    select * into acct from acc_accounts where id = p_account and shop_id = p_shop and active;
    if acct.id is null then raise exception 'الحساب ده مش في محلك.' using errcode = 'P0001'; end if;
  end if;

  -- R14.8 credit (آجل): the whole invoice, for a customer in the book, within the owner's limit per customer
  if p_pay = 'credit' then
    if cust is null then raise exception 'الآجل لزبون متسجل بس: اختار الزبون أو اكتب رقمه.' using errcode = 'P0001'; end if;
    select credit_limit into lim from acc_settings where shop_id = p_shop;
    if coalesce(lim, 0) <= 0 then raise exception 'الآجل مقفول في المحل. صاحب المحل يفتحه من «الحسابات».' using errcode = 'P0001'; end if;
    select coalesce(sum(total), 0) into owed from receipts
      where customer_id = cust and pay_method = 'credit' and credit_paid_at is null and voided_at is null;
    if owed + sub - coalesce(p_discount, 0) > lim then
      raise exception 'الزبون ده عليه % جنيه، والحد % جنيه.', owed, lim using errcode = 'P0001', hint = 'credit_limit';
    end if;
  end if;

  src := coalesce(p_source, case when t.id is not null then 'app' when cust is not null then 'regular' else 'street' end);
  if src not in ('street', 'regular', 'app', 'phone', 'home') then raise exception 'اختار الزبون جه منين.' using errcode = 'P0001'; end if;

  update shops set next_receipt_no = next_receipt_no + 1 where id = p_shop returning next_receipt_no - 1 into no_;
  insert into receipts (shop_id, no, ticket_id, barber, customer_name, customer_phone, source, items, discount, total, pay_method,
                        note, created_by, customer_id, idem_key, payments, tip, account_id, pay_label, promo)
  values (p_shop, no_, t.id, left(trim(coalesce(p_barber, '')), 60),
          left(coalesce(nullif(trim(coalesce(p_name, '')), ''), c.name, t.name, ''), 60), coalesce(ph, c.phone),
          src, clean, coalesce(p_discount, 0), sub - coalesce(p_discount, 0), coalesce(p_pay, 'cash'),
          left(trim(coalesce(p_note, '')), 200), auth.uid(), cust, p_key, pays, coalesce(p_tip, 0), acct.id, coalesce(left(acct.name, 40), ''), pm.code)
  returning * into r;

  insert into stock_moves (shop_id, item_id, delta, reason, receipt_id, stock_after, created_by)
  select p_shop, (l->>'item_id')::uuid, -(l->>'qty')::int, 'sale', r.id, (l->>'stock_after')::int, auth.uid()
  from jsonb_array_elements(clean) l where l->>'stock_after' is not null;

  if jsonb_array_length(overrides) > 0 then
    perform audit_write(p_shop, 'receipt.price', 'receipts', r.id::text, null, jsonb_build_object('no', r.no, 'lines', overrides), 'سعر غير سعر القائمة');
  end if;

  -- the booking: finished and paid with this invoice
  if t.id is not null then
    if t.status in ('queued', 'called', 'serving') then
      perform shop_close_ticket(t.id, 'done');
    end if;
    update tickets set status = 'paid', finished_at = coalesce(finished_at, now()), paid_total = r.total,
      pay_method = r.pay_method, pay_discount = r.discount
    where id = t.id;
  end if;
  return to_jsonb(r) || jsonb_build_object('shop_name', s.name, 'shop_area', s.area);
end $$;

-- live version: 20261212000000_accounting; adds the summary (R16.3)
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
    'sales', shop_sales_report(p_shop, p_from, p_to),
    -- R16.3: profit after the cost of goods, expenses and staff; profit vs money received vs debts
    'summary', (with s as (
        select coalesce(sum(total), 0) sales from receipts where shop_id = p_shop and voided_at is null and created_at >= t0 and created_at < t1
      ), g as (
        select coalesce(sum(coalesce(i.cost, 0) * (l->>'qty')::int), 0) cogs
        from receipts r, jsonb_array_elements(r.items) l join shop_items i on i.id = (l->>'item_id')::uuid
        where r.shop_id = p_shop and r.voided_at is null and r.created_at >= t0 and r.created_at < t1 and l->>'item_id' is not null
      ), e as (
        select coalesce(sum(amount) filter (where not review_pending), 0) confirmed, coalesce(sum(amount) filter (where review_pending), 0) pending
        from shop_expenses where shop_id = p_shop and voided_at is null and day between p_from and p_to
      ), st as (
        select coalesce(sum(amount), 0) staff from acc_staff_moves
        where shop_id = p_shop and voided_at is null and kind in ('advance', 'payout') and created_at >= t0 and created_at < t1
      ), m as (
        select coalesce(sum(case when kind = 'refund' then -amount else amount end) filter (where kind in ('sale', 'refund')), 0) received,
               coalesce(sum(amount) filter (where kind = 'tip'), 0) tips
        from acc_ledger where shop_id = p_shop and voided_at is null and at >= t0 and at < t1
      )
      select jsonb_build_object('sales', s.sales, 'cogs', g.cogs, 'gross', s.sales - g.cogs, 'expenses', e.confirmed,
        'expenses_pending', e.pending, 'staff', st.staff, 'net', s.sales - g.cogs - e.confirmed - e.pending - st.staff,
        'received', m.received, 'tips', m.tips,
        'debts', (select coalesce(sum(total), 0) from receipts where shop_id = p_shop and pay_method = 'credit' and credit_paid_at is null and voided_at is null))
      from s, g, e, st, m));
end $$;

do $$
declare f text;
begin
  foreach f in array array['business_next_no(uuid)', 'receipts_business_no()', 'acc_period_guard()', 'acc_closed_until(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  foreach f in array array['acc_close_period(uuid, date, text)', 'acc_reopen_period(uuid, text)', 'acc_periods(uuid)',
      'shop_promo_save(uuid, text, text, int, timestamptz, int)', 'shop_promo_set_active(uuid, text, boolean)', 'shop_promos_list(uuid)',
      'pos_accounts(uuid)', 'shop_item_set_barcode(uuid, text)', 'shop_item_by_barcode(uuid, text)', 'acc_receipt_set(uuid, text, text, text, text)',
      'acc_set_discount_limit(uuid, int)', 'pos_print_log(uuid, text)', 'acc_expense_attach(uuid, text)', 'acc_expense_review(uuid, int)',
      'pos_sell(uuid, text, jsonb, int, text, uuid, text, text, text, uuid, text, text, jsonb, int, uuid, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
