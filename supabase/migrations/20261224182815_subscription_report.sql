-- Admin 4.0 (4.6b): free period to paying, renewals, why shops left, and the break-even point. Read only.
-- Main shops only, no test shops. A paid invoice counts when it is a plan invoice above 0 that was not refunded in full.
create function admin_subscription_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz := (p_from::timestamp at time zone 'Africa/Cairo'); t1 timestamptz := ((p_to + 1)::timestamp at time zone 'Africa/Cairo');
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return (with real as materialized (
      select s.id, s.deleted_at from shops s where s.main_shop_id is null and not is_test_shop(s.id)
    ), paid as materialized (
      select i.shop_id, i.settled_at, i.period_end from invoices i join real r on r.id = i.shop_id
      where i.status = 'paid' and i.kind = 'plan' and i.egp > 0
        and i.egp > (select coalesce(sum(f.egp), 0) from plan_refunds f where f.invoice_id = i.id)
    ), first_paid as (   -- the free period's end is wiped when a shop pays, so paying itself is the event
      select shop_id from paid group by shop_id having min(settled_at) >= t0 and min(settled_at) < t1
    ), left_free as (
      select su.shop_id from subscriptions su join real r on r.id = su.shop_id
      where su.status in ('trial', 'canceled') and su.trial_ends_at >= t0 and su.trial_ends_at < least(t1, now())
        and not exists (select 1 from paid p where p.shop_id = su.shop_id)
    ), ends as (
      select distinct p.shop_id, p.period_end from paid p where p.period_end >= t0 and p.period_end < least(t1, now())
    ), judged as (   -- renewed = a later period paid before the 7 days of grace ended
      select exists (select 1 from paid p where p.shop_id = e.shop_id and p.period_end > e.period_end
                       and p.settled_at < e.period_end + interval '7 days') as renewed,
             -- still in grace, or the team added days: not lost yet
             now() < greatest(e.period_end, su.period_end) + interval '7 days'
               and not exists (select 1 from paid p where p.shop_id = e.shop_id and p.period_end > e.period_end) as waiting
      from ends e left join subscriptions su on su.shop_id = e.shop_id
    ), ended as (
      select nullif(btrim(c.lost_reason), '') as reason from real r left join shop_crm c on c.shop_id = r.id
      where r.deleted_at is null and sub_state(r.id) = 'ended'
    ), cost as (
      select coalesce(sum(amount), 0) as egp from platform_expense_schedules where active
    ), price as (
      select p.key, p.name, p.sort, (plan_quote(p.key, 'month')->>'egp')::int as egp from plans p where p.active and p.usd > 0
    )
    select jsonb_build_object(
      'trial', jsonb_build_object('paid', (select count(*) from first_paid), 'left', (select count(*) from left_free)),
      'renewal', (select jsonb_build_object('renewed', count(*) filter (where renewed), 'waiting', count(*) filter (where not renewed and waiting),
                                            'lost', count(*) filter (where not renewed and not waiting)) from judged),
      'ended', (select count(*) from ended),
      'no_reason', (select count(*) from ended where reason is null),
      'reasons', coalesce((select jsonb_agg(jsonb_build_object('reason', reason, 'n', n) order by n desc, reason) from (
          select reason, count(*) n from ended where reason is not null group by 1 order by 2 desc, 1 limit 10) x), '[]'::jsonb),
      'fixed_monthly', (select egp from cost),
      'paying', (select count(*) from real r where r.deleted_at is null and sub_state(r.id) = 'active' and exists (select 1 from paid p where p.shop_id = r.id)),
      -- null when no fixed expense is recorded: «0 shops» would read as already covered
      'break_even', coalesce((select jsonb_agg(jsonb_build_object('plan', p.name, 'egp', p.egp,
          'shops', case when c.egp > 0 then ceil(c.egp / p.egp)::int end) order by p.sort) from price p cross join cost c where p.egp > 0), '[]'::jsonb)));
end $$;
revoke all on function admin_subscription_report(date, date) from public, anon;
grant execute on function admin_subscription_report(date, date) to authenticated;
