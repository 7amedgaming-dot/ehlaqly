-- Shop roles and the protected audit log (owner's master plan R26.1, R26.4, R26.5; phase 08).
--
-- Roles: the owner is shops.owner_id; everyone else is a chair linked to an account (chairs.profile_id) with
-- chairs.role = manager | cashier | accountant | barber. The admin passes every check, like require_staff.
--   * shop_role(shop): the caller's role in that shop (owner / manager / cashier / accountant / barber / admin / null).
--   * shop_role_perms(role): what each role may do. One list, read by the server checks and by the desk
--     (shop_my_access) to hide what the role can't open. The browser never decides anything from it.
--   * shop_can(shop, perm) / require_shop_perm(shop, perm): the role-aware checks. require_owner and
--     require_staff stay exactly as they were.
--   Permissions: queue, pos, crm, crm_merge, shift, shift_reopen, reports, money, audit, team, settings, search.
--
-- Each worker sees only their own data (R26.5): a role without «reports» (barber, cashier) gets shop_report and
-- shop_sales_report filtered to their own chair. Accounts and shifts need «shift»; the customer book needs «crm»
-- («pos» may still search it to pick a customer at the till). Expenses and profit in shop_report need «money».
--
-- audit_log: who, when, which role, what, before / after, reason. Written only by triggers and SECURITY DEFINER
-- functions (audit_write). No grants to browser roles, RLS on with no policies, and a trigger refuses every
-- update; a delete only goes through when its shop no longer exists (the same rule as acc_no_delete).
-- Logged by trigger: team changes (chairs), shifts, customer edits and deletes, voided invoices and ledger rows,
-- staff pay settings, and the shop's main fields. Read with shop_audit_log (perm «audit»).
-- No money rule changes here: POS, invoices, payroll and stock work as before (phases 09–11).

-- ============================================================ roles
alter table chairs drop constraint if exists chairs_role_check;
alter table chairs add constraint chairs_role_check check (role in ('barber', 'manager', 'cashier', 'accountant'));

/** Internal: the caller's role in a shop, or null. A deleted shop gives no role. */
create or replace function shop_role(p_shop uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from shops where id = p_shop and owner_id = auth.uid() and deleted_at is null) then 'owner'
    else coalesce(
      (select c.role from chairs c join shops s on s.id = c.shop_id
        where c.shop_id = p_shop and c.profile_id = auth.uid() and s.deleted_at is null
        order by case c.role when 'manager' then 1 when 'accountant' then 2 when 'cashier' then 3 else 4 end limit 1),
      case when is_admin() then 'admin' end)
  end
$$;

/** What each role may do. Owner-only: crm_merge, shift_reopen, team, settings. */
create or replace function shop_role_perms(p_role text) returns text[]
language sql immutable as $$
  select case
    when p_role in ('owner', 'admin') then
      array['queue', 'pos', 'crm', 'crm_merge', 'shift', 'shift_reopen', 'reports', 'money', 'audit', 'team', 'settings', 'search']
    when p_role = 'manager' then array['queue', 'pos', 'crm', 'shift', 'reports', 'audit', 'search']
    when p_role = 'cashier' then array['queue', 'pos', 'crm', 'shift', 'search']
    when p_role = 'accountant' then array['shift', 'reports', 'money', 'audit', 'search']
    when p_role = 'barber' then array['queue', 'pos', 'search']
    else '{}'::text[]
  end
$$;

create or replace function shop_can(p_shop uuid, p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_perm = any (shop_role_perms(shop_role(p_shop)))
$$;

create or replace function require_shop_perm(p_shop uuid, p_perm text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if shop_can(p_shop, p_perm) then return; end if;
  if shop_role(p_shop) is null then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  raise exception 'دورك في المحل مش مسموح له بده. كلّم صاحب المحل.' using errcode = 'P0001', hint = 'role_denied';
end $$;

/** Staff: my role here and what it opens (the desk hides the rest; the server checks again on every call). */
create or replace function shop_my_access(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r text;
begin
  perform require_staff(p_shop);
  r := shop_role(p_shop);
  return jsonb_build_object('role', r, 'perms', to_jsonb(shop_role_perms(r)),
    'chair_id', (select id from chairs where shop_id = p_shop and profile_id = auth.uid() order by position limit 1));
end $$;

/** Internal: the caller's own chair in a shop (name and id), for the «own data only» reports. */
create or replace function my_chair(p_shop uuid) returns chairs
language sql stable security definer set search_path = public as $$
  select * from chairs where shop_id = p_shop and profile_id = auth.uid() order by position limit 1
$$;

-- ============================================================ the audit log
create table if not exists audit_log (
  id bigint generated always as identity primary key,
  shop_id uuid,                          -- no foreign key: the log outlives what it describes
  at timestamptz not null default now(),
  actor uuid,                            -- null: the system (a cron job, a trigger with no signed-in user)
  actor_role text,
  action text not null check (length(action) between 1 and 60),
  entity text not null check (length(entity) between 1 and 40),
  entity_id text,
  before jsonb,
  after jsonb,
  reason text not null default '' check (length(reason) <= 200)
);
create index if not exists audit_log_shop on audit_log (shop_id, at desc);
alter table audit_log enable row level security;   -- no policies: browser roles read it only through shop_audit_log
revoke all on audit_log from public, anon, authenticated;

create or replace function audit_log_locked() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from shops where id = old.shop_id) then return old; end if;
  raise exception 'سجل العمليات مبيتعدلش ومبيتمسحش.' using errcode = 'P0001';
end $$;
drop trigger if exists audit_log_locked on audit_log;
create trigger audit_log_locked before update or delete on audit_log for each row execute function audit_log_locked();
create or replace function audit_log_no_truncate() returns trigger language plpgsql as $$
begin
  raise exception 'سجل العمليات مبيتمسحش.' using errcode = 'P0001';
end $$;
drop trigger if exists audit_log_no_truncate on audit_log;
create trigger audit_log_no_truncate before truncate on audit_log for each statement execute function audit_log_no_truncate();

/** Internal: one audit row, by the signed-in user (if any) with their role in the shop at that moment. */
create or replace function audit_write(p_shop uuid, p_action text, p_entity text, p_entity_id text,
                                       p_before jsonb default null, p_after jsonb default null, p_reason text default '')
returns void language sql security definer set search_path = public as $$
  insert into audit_log (shop_id, actor, actor_role, action, entity, entity_id, before, after, reason)
  values (p_shop, auth.uid(), case when auth.uid() is not null and p_shop is not null then shop_role(p_shop) end,
          left(p_action, 60), left(p_entity, 40), p_entity_id, p_before, p_after, left(coalesce(p_reason, ''), 200))
$$;

/**
 * Trigger: logs the row before / after. The shop is new.shop_id (or id for the shops table itself).
 * Columns browser roles may not read are left out (shops.invite_code; chairs.profile_id becomes «linked»).
 * An update that changed nothing is not logged.
 */
create or replace function audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb := case when tg_op <> 'INSERT' then audit_clean(to_jsonb(old)) end;
        n jsonb := case when tg_op <> 'DELETE' then audit_clean(to_jsonb(new)) end;
        r jsonb := coalesce(n, o);
        sid uuid := case when tg_table_name = 'shops' then (r->>'id')::uuid else (r->>'shop_id')::uuid end;
begin
  if tg_op = 'UPDATE' and o = n then return null; end if;
  perform audit_write(sid, tg_table_name || '.' || lower(tg_op), tg_table_name,
                      r->>case when tg_table_name = 'acc_staff' then 'chair_id' else 'id' end, o, n);
  return null;
end $$;

create or replace function audit_clean(p jsonb) returns jsonb language sql immutable as $$
  select case when p ? 'profile_id' then (p - 'invite_code' - 'profile_id') || jsonb_build_object('linked', p->>'profile_id' is not null)
              else p - 'invite_code' end
$$;

drop trigger if exists chairs_audit on chairs;
create trigger chairs_audit after insert or delete or update of role, commission_pct, profile_id, barber_name on chairs
  for each row execute function audit_row();
drop trigger if exists acc_shifts_audit on acc_shifts;
create trigger acc_shifts_audit after insert or update on acc_shifts for each row execute function audit_row();
drop trigger if exists shop_customers_audit on shop_customers;
create trigger shop_customers_audit after delete or update of name, phone, notes on shop_customers
  for each row execute function audit_row();
drop trigger if exists receipts_void_audit on receipts;
create trigger receipts_void_audit after update of voided_at on receipts
  for each row when (old.voided_at is null and new.voided_at is not null) execute function audit_row();
drop trigger if exists acc_ledger_void_audit on acc_ledger;
create trigger acc_ledger_void_audit after update of voided_at on acc_ledger
  for each row when (old.voided_at is null and new.voided_at is not null) execute function audit_row();
drop trigger if exists acc_staff_audit on acc_staff;
create trigger acc_staff_audit after insert or update on acc_staff for each row execute function audit_row();
drop trigger if exists shops_audit on shops;
create trigger shops_audit after update of name, area, hours, owner_id, deleted_at, is_verified, auto_accept on shops
  for each row when (old.name is distinct from new.name or old.area is distinct from new.area or old.hours is distinct from new.hours
                     or old.owner_id is distinct from new.owner_id or old.deleted_at is distinct from new.deleted_at
                     or old.is_verified is distinct from new.is_verified or old.auto_accept is distinct from new.auto_accept)
  execute function audit_row();

/** Owner, manager, accountant: the shop's log, newest first, with who did it. */
create or replace function shop_audit_log(p_shop uuid, p_before bigint default null, p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_shop_perm(p_shop, 'audit');
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'actor_role', l.actor_role,
            'actor_name', (select full_name from profiles where id = l.actor), 'action', l.action, 'entity', l.entity,
            'entity_id', l.entity_id, 'before', l.before, 'after', l.after, 'reason', l.reason) order by l.id desc)
    from (select * from audit_log where shop_id = p_shop and (p_before is null or id < p_before)   -- p_before: the last id shown
          order by id desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) l), '[]'::jsonb);
end $$;

-- ============================================================ team: the new roles
-- live version from 20261126000000_shop_growth.sql
create or replace function shop_team_set(p_chair uuid, p_role text, p_commission int) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  if p_role not in ('barber', 'manager', 'cashier', 'accountant') then raise exception 'الدور مش مظبوط.' using errcode = 'P0001'; end if;
  if p_commission is null or p_commission not between 0 and 100 then raise exception 'النسبة من 0 لـ 100.' using errcode = 'P0001'; end if;
  update chairs set role = p_role, commission_pct = p_commission where id = p_chair;
end $$;

-- ============================================================ R26.5: each role sees only what it may (copies of the live versions)
-- live version from 20261212000000_accounting.sql
create or replace function shop_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb; owner_ boolean := shop_can(p_shop, 'money');
        mine boolean := not shop_can(p_shop, 'reports'); me chairs := my_chair(p_shop);   -- R26.5: own chair only
begin
  perform require_staff(p_shop);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  with sales as (
    select (r.created_at at time zone 'Africa/Cairo')::date as day, r.source, r.total as amount, r.items, nullif(r.barber, '') as barber
    from receipts r
    where r.shop_id = p_shop and r.voided_at is null and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
      and (not mine or r.barber = me.barber_name)
    union all
    select (t.finished_at at time zone 'Africa/Cairo')::date, case when t.source = 'app' then 'app' else 'street' end,
           coalesce(t.paid_total, t.price),
           (select coalesce(jsonb_agg(jsonb_build_object('key', k, 'name', c.name)), '[]'::jsonb)
              from unnest(t.services) k join service_catalog c on c.key = k),
           (select ch.barber_name from chairs ch where ch.id = coalesce(t.chair_id, t.preferred_chair_id))
    from tickets t
    where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null
      and (t.finished_at at time zone 'Africa/Cairo')::date between p_from and p_to
      and (not mine or coalesce(t.chair_id, t.preferred_chair_id) = me.id)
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
                   and (coalesce(t.called_at, t.created_at) at time zone 'Africa/Cairo')::date between p_from and p_to
                   and (not mine or coalesce(t.chair_id, t.preferred_chair_id) = me.id)),
    'app_bookings', (select count(*) from tickets t where t.shop_id = p_shop and t.source = 'app'
                       and t.status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show')
                       and (t.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
                       and (not mine or coalesce(t.chair_id, t.preferred_chair_id) = me.id)),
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

-- live version from 20261206000000_pos_input_checks.sql
create or replace function shop_sales_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb; mine boolean := not shop_can(p_shop, 'reports'); me chairs := my_chair(p_shop);   -- R26.5
begin
  perform require_staff(p_shop);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  with inv as (
    select r.* from receipts r
    where r.shop_id = p_shop and r.voided_at is null and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
      and (not mine or r.barber = me.barber_name)
  ), lines as (
    select line_kind(l) as kind, l->>'name' as name, coalesce((l->>'qty')::int, 1) as qty, line_total(l) as amount
    from inv, jsonb_array_elements(inv.items) l
  )
  select jsonb_build_object(
    'invoices', (select count(*) from inv),
    'total', (select coalesce(sum(total), 0) from inv),
    'discount', (select coalesce(sum(discount), 0) from inv),
    'average', (select coalesce(round(avg(total)), 0) from inv),
    'voided', (select count(*) from receipts r where r.shop_id = p_shop and r.voided_at is not null
                 and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
                 and (not mine or r.barber = me.barber_name)),
    'by_kind', jsonb_build_object(
       'service', (select coalesce(sum(amount), 0) from lines where kind = 'service'),
       'product', (select coalesce(sum(amount), 0) from lines where kind = 'product'),
       'drink', (select coalesce(sum(amount), 0) from lines where kind = 'drink'),
       'custom', (select coalesce(sum(amount), 0) from lines where kind = 'custom')),
    'by_pay', coalesce((select jsonb_object_agg(pay_method, jsonb_build_object('n', n, 'amount', a))
                        from (select pay_method, count(*) n, sum(total) a from inv group by 1) x), '{}'::jsonb),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'n', n, 'amount', a) order by d)
                        from (select (created_at at time zone 'Africa/Cairo')::date d, count(*) n, sum(total) a from inv group by 1) x), '[]'::jsonb),
    'top_services', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'n', n, 'amount', a) order by n desc)
                              from (select name, sum(qty) n, sum(amount) a from lines where kind = 'service' group by 1 order by 2 desc limit 5) x), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'kind', kind, 'n', n, 'amount', a) order by n desc)
                              from (select name, kind, sum(qty) n, sum(amount) a from lines where kind in ('product', 'drink') group by 1, 2 order by 3 desc limit 5) x), '[]'::jsonb)
  ) into res;
  return res;
end $$;

-- live version from 20261212000000_accounting.sql
create or replace function acc_overview(p_shop uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Africa/Cairo')::date; own boolean := is_shop_owner(p_shop); st acc_settings;
begin
  perform require_shop_perm(p_shop, 'shift');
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

-- live version from 20261212000000_accounting.sql
create or replace function acc_shift_open(p_shop uuid, p_opening numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s acc_shifts;
begin
  perform require_shop_perm(p_shop, 'shift');
  perform require_tier(p_shop, 2);
  perform acc_ensure(p_shop);
  if p_opening is null or p_opening < 0 or p_opening > 10000000 then raise exception 'اكتب الفلوس اللي في الدرج.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = p_shop for update;
  if exists (select 1 from acc_shifts where shop_id = p_shop and closed_at is null) then raise exception 'فيه وردية مفتوحة. اقفلها الأول.' using errcode = 'P0001'; end if;
  insert into acc_shifts (shop_id, opened_by, opening_cash) values (p_shop, auth.uid(), round(p_opening, 2)) returning * into s;
  return to_jsonb(s);
end $$;

-- live version from 20261212000000_accounting.sql
create or replace function acc_shift_report(p_shift uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s acc_shifts; till timestamptz;
begin
  select * into s from acc_shifts where id = p_shift;
  if s.id is null then raise exception 'الوردية دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_shop_perm(s.shop_id, 'shift');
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

-- live version from 20261212000000_accounting.sql
create or replace function acc_shift_close(p_shop uuid, p_counted numeric, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare s acc_shifts; exp_ numeric; d numeric; cash uuid;
begin
  perform require_shop_perm(p_shop, 'shift');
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

-- live version from 20261205000000_pos_fixes.sql
create or replace function shop_customer_search(p_shop uuid, p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := trim(coalesce(p_q, '')); qd text := regexp_replace(trim(coalesce(p_q, '')), '[^0-9+]', '', 'g');
begin
  if not shop_can(p_shop, 'pos') then perform require_shop_perm(p_shop, 'crm'); end if;   -- the till picks a customer too
  return coalesce((select jsonb_agg(x order by x->>'last_at' desc nulls last) from (
    select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone,
      'visits', (select count(*) from receipts r where r.customer_id = c.id and r.voided_at is null),
      'spent', (select coalesce(sum(r.total), 0) from receipts r where r.customer_id = c.id and r.voided_at is null),
      'last_at', (select max(r.created_at) from receipts r where r.customer_id = c.id and r.voided_at is null)) x
    from shop_customers c
    where c.shop_id = p_shop
      -- a name search has no digits: then the phone must not match everything ('%%')
      and (q = '' or c.name ilike '%' || q || '%' or (qd <> '' and c.phone like '%' || qd || '%'))
    order by c.created_at desc limit 50) y), '[]'::jsonb);
end $$;

-- live version from 20261204000000_pos.sql
create or replace function shop_customer_get(p_customer uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c shop_customers;
begin
  select * into c from shop_customers where id = p_customer;
  if c.id is null then raise exception 'الزبون ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_shop_perm(c.shop_id, 'crm');
  return to_jsonb(c) || jsonb_build_object(
    'visits', (select count(*) from receipts r where r.customer_id = c.id and r.voided_at is null),
    'spent', (select coalesce(sum(r.total), 0) from receipts r where r.customer_id = c.id and r.voided_at is null),
    'top', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'kind', kind, 'n', n) order by n desc) from (
        select l->>'name' as name, coalesce(l->>'kind', 'service') as kind, sum(coalesce((l->>'qty')::int, 1)) n
        from receipts r, jsonb_array_elements(r.items) l
        where r.customer_id = c.id and r.voided_at is null group by 1, 2 order by 3 desc limit 8) x), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
        select * from receipts r where r.customer_id = c.id order by r.created_at desc limit 50) r), '[]'::jsonb));
end $$;

-- live version from 20261204000000_pos.sql
create or replace function shop_customer_save(p_shop uuid, p_id uuid, p_name text, p_phone text default null, p_notes text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare c shop_customers; ph text := clean_phone(p_phone); nm text := left(trim(coalesce(p_name, '')), 60);
begin
  perform require_shop_perm(p_shop, 'crm');
  if nm = '' and ph is null then raise exception 'اكتب اسم الزبون أو رقمه.' using errcode = 'P0001'; end if;
  if length(coalesce(p_notes, '')) > 500 then raise exception 'الملاحظات أقصاها 500 حرف.' using errcode = 'P0001'; end if;
  if ph is not null and exists (select 1 from shop_customers where shop_id = p_shop and phone = ph and id is distinct from p_id) then
    raise exception 'الرقم ده متسجل لزبون تاني.' using errcode = 'P0001';
  end if;
  if p_id is null then
    if (select count(*) from shop_customers where shop_id = p_shop) >= 20000 then raise exception 'الدفتر اتملى.' using errcode = 'P0001'; end if;
    insert into shop_customers (shop_id, name, phone, notes) values (p_shop, nm, ph, trim(coalesce(p_notes, ''))) returning * into c;
  else
    update shop_customers set name = nm, phone = ph, notes = trim(coalesce(p_notes, '')) where id = p_id and shop_id = p_shop returning * into c;
    if c.id is null then raise exception 'الزبون ده مش في دفترك.' using errcode = 'P0001'; end if;
  end if;
  return to_jsonb(c);
end $$;

-- ============================================================ grants
do $$
declare f text;
begin
  -- internal helpers: not callable by app users
  foreach f in array array['shop_role(uuid)', 'shop_can(uuid, text)', 'require_shop_perm(uuid, text)', 'my_chair(uuid)',
                           'audit_write(uuid, text, text, text, jsonb, jsonb, text)', 'audit_row()', 'audit_clean(jsonb)',
                           'audit_log_locked()', 'audit_log_no_truncate()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['shop_my_access(uuid)', 'shop_audit_log(uuid, bigint, int)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
