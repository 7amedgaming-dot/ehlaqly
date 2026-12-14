-- Subscription V2 (02b-2b-2b-2, part: branch inheritance). A Business branch
-- has no plan invoices of its own: its plan follows the main shop
-- (effective_subscription), so its paid version and quota anniversary must
-- follow the main shop's paid periods too. Before this, a branch fell back to
-- its legacy pin or the live catalog. Each branch keeps its own overrides,
-- usage counter and extras. Gate stays OFF.
create or replace function subscription_v2.paid_plan_at(p_shop uuid,p_plan text,p_at timestamptz)
returns public.plans language sql stable security invoker set search_path=pg_catalog as $$
  select jsonb_populate_record(null::public.plans, v.observed_plan)
  from public.shops b
  cross join lateral (
    select x.invoice_id,x.plan_key from subscription_v2.paid_periods x
    join public.invoices i on i.id=x.invoice_id and i.status='paid'
    join public.shops sh on sh.id=x.shop_id and sh.deleted_at is null
    where x.shop_id=coalesce(b.main_shop_id,b.id) and x.valid_from<=p_at
    order by x.valid_from desc,x.settled_at desc,x.invoice_id desc limit 1
  ) chosen
  join subscription_v2.invoice_versions v on v.invoice_id=chosen.invoice_id
  where b.id=p_shop and b.deleted_at is null and chosen.plan_key=p_plan
$$;

create or replace function subscription_v2.quota_anchor(p_shop uuid,p_at timestamptz)
returns timestamptz language sql stable security invoker set search_path=pg_catalog as $$
  select coalesce(
    (select x.valid_from from subscription_v2.paid_periods x
       join public.invoices i on i.id=x.invoice_id and i.status='paid'
      where x.shop_id=m.id and x.valid_from<=p_at
      order by x.valid_from desc,x.settled_at desc,x.invoice_id desc limit 1),
    (select coalesce(s.period_end,s.trial_ends_at) from public.subscriptions s where s.shop_id=m.id),
    m.created_at)
  from public.shops b join public.shops m on m.id=coalesce(b.main_shop_id,b.id)
  where b.id=p_shop
$$;

revoke all on function subscription_v2.paid_plan_at(uuid,text,timestamptz),
  subscription_v2.quota_anchor(uuid,timestamptz) from public,anon,authenticated,service_role;
