-- Admin 2.0 §14 and §25 (owner, 2026-12-09).
-- admin_books adds what the books lacked: money sent back (plan_refunds), net revenue, branch revenue, ARR,
--   the renewals due in the next 30 days (an expectation, kept apart from money collected) and the same numbers
--   for the period just before. Profit now also takes refunds off.
-- admin_audit_log filters by who, what (insert / update / delete), which row and dates, besides the table. The log
--   itself stays write-once (triggers platform_audit_no_change / no_truncate) and never holds secrets.
-- admin_audit_actors: the staff who appear in the log, for the «who» filter.

-- live version: 20261212000221_platform_roles_mfa_audit.sql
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
        'expenses', (select coalesce(sum(amount), 0) from platform_expenses where voided_at is null and day between p_from - days and p_from - 1)),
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
      -- profit = what was collected, less money sent back, less the platform's own expenses
      'profit_egp', (select coalesce(sum(egp), 0) from paid) - (select coalesce(sum(egp), 0) from refunds)
                    - (select coalesce(sum(amount), 0) from exp)));
end $$;

-- live version: 20261212000221_platform_roles_mfa_audit.sql; more filters. Old callers keep working (defaults).
drop function if exists admin_audit_log(int, bigint, text);
create or replace function admin_audit_log(p_limit int default 100, p_before bigint default null, p_table text default null,
  p_actor uuid default null, p_action text default null, p_from date default null, p_to date default null, p_target text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('audit.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(x order by x.id desc), '[]'::jsonb) from (
    select l.id, l.at, l.actor, coalesce(p.full_name, '') as actor_name, l.actor_role, l.aal, l.action, l.target_table, l.target_id, l.before, l.after
    from platform_audit_log l left join profiles p on p.id = l.actor
    where (p_before is null or l.id < p_before) and (p_table is null or l.target_table = p_table)
      and (p_actor is null or l.actor = p_actor) and (p_action is null or l.action = p_action)
      and (p_target is null or l.target_id = p_target)
      and (p_from is null or l.at >= (p_from::timestamp at time zone 'Africa/Cairo'))
      and (p_to is null or l.at < ((p_to + 1)::timestamp at time zone 'Africa/Cairo'))
    order by l.id desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) x);
end $$;

create or replace function admin_audit_actors() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('audit.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.actor, 'name', coalesce(p.full_name, ''), 'n', a.n) order by a.n desc)
    from (select actor, count(*) as n from platform_audit_log where actor is not null group by actor) a
    left join profiles p on p.id = a.actor), '[]'::jsonb);
end $$;

do $$ begin
  revoke all on function admin_audit_log(int, bigint, text, uuid, text, date, date, text), admin_audit_actors() from public, anon;
  grant execute on function admin_audit_log(int, bigint, text, uuid, text, date, date, text), admin_audit_actors() to authenticated;
end $$;
