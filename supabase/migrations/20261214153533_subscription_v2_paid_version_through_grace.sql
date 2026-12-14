-- Subscription V2 (02b-2b-2b-2, part: grace/reward/temporary days). The last
-- paid version keeps applying after its recorded paid end while the shop is
-- still in grace, rewarded extra days or temporary days. Before this, those
-- days fell back to the legacy pin or the live catalog. ticket_limit and
-- sub_state still end access when the subscription ends; gate stays OFF.
-- A newer paid period (renewal, upgrade) still wins from its own start, and a
-- different effective plan key (admin change) still reads the catalog.
create or replace function subscription_v2.paid_plan_at(p_shop uuid,p_plan text,p_at timestamptz)
returns public.plans language sql stable security invoker set search_path=pg_catalog as $$
  select jsonb_populate_record(null::public.plans, v.observed_plan)
  from (
    select x.invoice_id,x.plan_key from subscription_v2.paid_periods x
    join public.invoices i on i.id=x.invoice_id and i.status='paid'
    join public.shops sh on sh.id=x.shop_id and sh.deleted_at is null
    where x.shop_id=p_shop and x.valid_from<=p_at
    order by x.valid_from desc,x.settled_at desc,x.invoice_id desc limit 1
  ) chosen
  join subscription_v2.invoice_versions v on v.invoice_id=chosen.invoice_id
  where chosen.plan_key=p_plan
$$;

-- Same choice for the quota anniversary, so grace days stay in the paid cycle.
create or replace function subscription_v2.quota_anchor(p_shop uuid,p_at timestamptz)
returns timestamptz language sql stable security invoker set search_path=pg_catalog as $$
  select coalesce(
    (select x.valid_from from subscription_v2.paid_periods x
       join public.invoices i on i.id=x.invoice_id and i.status='paid'
      where x.shop_id=p_shop and x.valid_from<=p_at
      order by x.valid_from desc,x.settled_at desc,x.invoice_id desc limit 1),
    (select coalesce(s.period_end,s.trial_ends_at) from public.subscriptions s where s.shop_id=p_shop),
    (select h.created_at from public.shops h where h.id=p_shop))
$$;

revoke all on function subscription_v2.paid_plan_at(uuid,text,timestamptz),
  subscription_v2.quota_anchor(uuid,timestamptz) from public,anon,authenticated,service_role;
