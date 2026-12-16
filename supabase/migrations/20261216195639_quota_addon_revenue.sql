-- Keep historical journal lines immutable. Add-ons are invoice revenue, never
-- manual revenue: admin_books adds revenue:other:* to paid invoices for profit.
alter table public.platform_journal_lines
  drop constraint platform_journal_lines_account_check,
  add constraint platform_journal_lines_account_check check (
    account ~ '^(treasury|revenue:(subscriptions|branches|quota_addon|other:[a-z_]{2,30})|contra_revenue:refunds|expense:[a-z_]{2,30}|fee|equity:(opening|partner)|liability:client_funds|suspense)$'
  );

-- Keep the existing payment route and journal idempotency (20261215050134).
create or replace function platform_ledger_on_invoice() returns trigger
language plpgsql security definer set search_path = public as $$
declare amt bigint := new.egp::bigint * 100;
begin
  if new.status <> 'paid' or (tg_op = 'UPDATE' and old.status = 'paid') or new.egp <= 0 or new.provider = 'coupon' then
    return null;
  end if;
  perform platform_ledger_post(
    (coalesce(new.settled_at, now()) at time zone 'Africa/Cairo')::date, 'revenue',
    jsonb_build_array(jsonb_build_object('account', 'treasury', 'treasury', platform_treasury_route(new.provider), 'amount', amt),
                      jsonb_build_object('account', case when new.kind = 'quota_addon' then 'revenue:quota_addon'
                                                       when new.kind = 'branches' then 'revenue:branches' else 'revenue:subscriptions' end,
                                         'amount', -amt)),
    'invoice', new.id::text, null, format(case when new.kind = 'quota_addon' then 'حجوزات إضافية %s · %s' else 'فاتورة اشتراك %s · %s' end, coalesce(new.number::text, '-'), new.provider));
  return null;
end $$;

-- Separate the add-on row in the dashboard and export (20261216150000).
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
      select i.*, case when i.kind = 'quota_addon' then 'حجوزات إضافية' else pl.name end as plan_name from invoices i join plans pl on pl.key = i.plan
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
      'unpaid', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'shop', s.name, 'plan', subscription_v2.invoice_item_name(i.id, i.kind, pl.name), 'egp', i.egp, 'created_at', i.created_at,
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
