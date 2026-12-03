-- Phase 08, R13.6: an optional manual cost per service (no supplies consumption, R18.1).
--   * shop_service_costs: the owner types what one service costs the shop (e.g. 10 EGP of products per haircut).
--     Private: shop_services is readable by everyone, so the cost lives in its own table with no browser access;
--     read and write only through the owner functions below.
--   * shop_service_costs_get(shop) / shop_service_cost_set(shop, key, cost | null = no cost): owner only.
--   * acc_report's summary counts it with the cost of goods: 'cogs' = goods + services, plus 'goods_cost' and
--     'services_cost'. Like product cost, the current cost is used for the whole period.
--   * acc_report is copied from its live version (20261212000155_pos_lines_print_periods.sql), only the summary changes.

create table if not exists shop_service_costs (
  shop_id uuid not null references shops (id) on delete cascade,
  key text not null references service_catalog (key),
  cost int not null check (cost between 0 and 100000),
  updated_at timestamptz not null default now(),
  primary key (shop_id, key)
);
alter table shop_service_costs enable row level security;

/** Owner: the manual cost of each service, {key: cost}. */
create or replace function shop_service_costs_get(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return coalesce((select jsonb_object_agg(key, cost) from shop_service_costs where shop_id = p_shop), '{}'::jsonb);
end $$;

/** Owner: set a service's manual cost (EGP, 0 – 100,000); null removes it. */
create or replace function shop_service_cost_set(p_shop uuid, p_key text, p_cost int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if p_cost is null then
    delete from shop_service_costs where shop_id = p_shop and key = p_key;
    return;
  end if;
  if p_cost not between 0 and 100000 then raise exception 'التكلفة من 0 لـ 100 ألف جنيه.' using errcode = 'P0001'; end if;
  if not exists (select 1 from service_catalog where key = p_key and (shop_id is null or shop_id = p_shop)) then
    raise exception 'الخدمة دي مش موجودة.' using errcode = 'P0001';
  end if;
  insert into shop_service_costs (shop_id, key, cost) values (p_shop, p_key, p_cost)
  on conflict (shop_id, key) do update set cost = excluded.cost, updated_at = now();
end $$;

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
      ), sc as (   -- R13.6: the owner's optional manual cost per service
        select coalesce(sum(c.cost * coalesce((l->>'qty')::int, 1)), 0) cost
        from receipts r, jsonb_array_elements(r.items) l join shop_service_costs c on c.shop_id = p_shop and c.key = l->>'key'
        where r.shop_id = p_shop and r.voided_at is null and r.created_at >= t0 and r.created_at < t1 and l->>'kind' = 'service'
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
      select jsonb_build_object('sales', s.sales, 'cogs', g.cogs + sc.cost, 'goods_cost', g.cogs, 'services_cost', sc.cost,
        'gross', s.sales - g.cogs - sc.cost, 'expenses', e.confirmed,
        'expenses_pending', e.pending, 'staff', st.staff, 'net', s.sales - g.cogs - sc.cost - e.confirmed - e.pending - st.staff,
        'received', m.received, 'tips', m.tips,
        'debts', (select coalesce(sum(total), 0) from receipts where shop_id = p_shop and pay_method = 'credit' and credit_paid_at is null and voided_at is null))
      from s, g, sc, e, st, m));
end $$;

do $$ begin
  revoke all on table shop_service_costs from public;
  revoke all on function shop_service_costs_get(uuid), shop_service_cost_set(uuid, text, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table shop_service_costs from anon, authenticated;
    revoke all on function shop_service_costs_get(uuid), shop_service_cost_set(uuid, text, int) from anon;
    grant execute on function shop_service_costs_get(uuid), shop_service_cost_set(uuid, text, int) to authenticated;
  end if;
end $$;
