-- Subscription V2 for new shops only (#501): upgrade/downgrade order follows the shop's catalog.
-- plan_change_quote and require_downgrade_staff_limit compared plans.sort (legacy order:
-- system 0, start 1, pro 2, chain 3). V2 orders startup 1, start 2, plus 3, pro 4, chain 5,
-- so an enrolled shop's upgrades and downgrades would be misclassified.
-- plan_rank: the selected offer's sort for an enrolled shop, plans.sort otherwise (unchanged).
-- Null when the key does not exist in that catalog, as the old joins returned no row.
create function subscription_v2.plan_rank(p_shop uuid, p_plan text) returns int
language sql stable security invoker set search_path = pg_catalog as $$
  select case when subscription_v2.is_v2_shop(p_shop) then (subscription_v2.offer_plan(p_plan)).sort
              else (select p.sort from public.plans p where p.key = p_plan) end
$$;
revoke all on function subscription_v2.plan_rank(uuid, text) from public, anon, authenticated, service_role;

-- public.plan_change_quote: copied from 20261216041724_subscription_v2_per_shop_routing.sql
create or replace function plan_change_quote(p_shop uuid, p_plan text, p_cycle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; q jsonb; target_rank int; current_rank int;
  paid_from timestamptz; cycle_length numeric; remaining numeric; difference int; current_full int;
begin
  perform require_owner(p_shop);
  q := plan_quote_for(p_shop, p_plan, p_cycle);
  s := effective_subscription(p_shop, now());
  if s.status is distinct from 'active' or s.period_end is null or s.period_end <= now() or s.plan = p_plan then
    return q;
  end if;
  target_rank := subscription_v2.plan_rank(p_shop, p_plan);
  current_rank := subscription_v2.plan_rank(p_shop, s.plan);
  if target_rank < current_rank then
    return q || jsonb_build_object('kind', 'downgrade', 'effective_at', s.period_end);
  end if;
  if p_cycle is distinct from s.cycle then
    return q || jsonb_build_object('kind', 'upgrade', 'requires_cycle', s.cycle, 'egp', null);
  end if;
  select min(period_start) into paid_from from invoices
    where shop_id = p_shop and status = 'paid' and period_end > now()
      and plan_change is distinct from 'upgrade';
  cycle_length := extract(epoch from (s.period_end -
    (s.period_end - case s.cycle when 'year' then interval '1 year' else interval '1 month' end)));
  remaining := greatest(0, extract(epoch from (s.period_end - greatest(now(), paid_from))));
  if subscription_v2.is_v2_shop(p_shop) then
    select (i.usd_full * i.egp_per_usd)::int into current_full
    from shops b
    join subscription_v2.paid_periods x on x.shop_id = coalesce(b.main_shop_id, b.id) and x.valid_from <= now()
    join invoices i on i.id = x.invoice_id and i.status = 'paid'
    where b.id = p_shop and x.plan_key = s.plan and i.cycle = s.cycle
    order by x.valid_from desc, x.settled_at desc, x.invoice_id desc limit 1;
  end if;
  current_full := coalesce(current_full, ((subscription_v2.shop_plan_quote(p_shop, s.plan, s.cycle))->>'egp_full')::int);
  difference := ceil(greatest(0, (q->>'egp_full')::int - current_full) * remaining / cycle_length);
  -- the difference to pay is a share of the full prices: the shop's own discount is for a whole month only
  return (q - array['base_egp', 'base_usd', 'base_pct', 'shop_pct']) || jsonb_build_object('kind', 'upgrade', 'effective_at', now(), 'period_end', s.period_end,
                                 'egp', difference, 'usd', round(difference / (q->>'egp_per_usd')::numeric),
                                 'discount_pct', 0, 'first_month', false);
end $$;

-- public.require_downgrade_staff_limit: copied from 20261216041724_subscription_v2_per_shop_routing.sql
create or replace function require_downgrade_staff_limit(p_shop uuid, p_plan text, p_invoice uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare staff_limit int; workers int;
begin
  select (plan_for_shop(p_shop, p_plan)).max_staff into staff_limit
  from subscriptions s
  where s.shop_id = p_shop and s.status <> 'trial' and s.period_end is not null
    and subscription_v2.plan_rank(p_shop, p_plan) < subscription_v2.plan_rank(p_shop, s.plan);
  if staff_limit is null then return; end if;
  if p_invoice is not null and subscription_v2.is_v2_shop(p_shop) then
    select coalesce(o.max_staff, (v.observed_plan->>'max_staff')::int) into staff_limit
    from subscription_v2.invoice_versions v
    join invoices i on i.id = v.invoice_id and i.shop_id = p_shop and i.plan = p_plan
    left join shop_plan_overrides o on o.shop_id = i.shop_id
    where v.invoice_id = p_invoice;
    if not found then raise exception 'راجع شروط طلب الدفع قبل التأكيد.' using errcode = 'P0001', hint = 'invoice_version_review'; end if;
  end if;

  select count(*) into workers
  from chairs c
  left join acc_staff a on a.chair_id = c.id
  where c.shop_id = p_shop
    and (a.status in ('active', 'leave') or (a.chair_id is null and c.profile_id is not null));

  if workers > staff_limit then
    raise exception 'عدد العمال الحالي (%) أكتر من حد الباقة الجديدة (%). قلّل العدد قبل تخفيض الباقة.', workers, staff_limit
      using errcode = 'P0001', hint = 'plan_limit';
  end if;
end $$;
