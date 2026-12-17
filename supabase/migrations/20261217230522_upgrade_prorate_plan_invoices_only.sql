-- An upgrade is charged for the days left of the paid plan period. A paid add-on (quota_addon) or branch fee
-- (branches) invoice also has a period_start, from the day it was paid: counting it moved the start back to today
-- and charged the free days kept before the first paid month (Staging 2026-12-18: Plus to Business 6825 instead of 2900).
-- Only plan invoices count now. The rest is plan_change_quote as in 20261216052055_subscription_v2_plan_rank.sql.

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
      and kind = 'plan' and plan_change is distinct from 'upgrade';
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
