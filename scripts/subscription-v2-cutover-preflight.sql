-- Subscription V2 cutover preflight; read-only, aggregate-only.
-- Existing pins are preparation records, not proof of current entitlements.
-- A missing/stale pin requires a fresh capture under the future cutover lock.
-- Zero drift here is not authorization to publish offers or activate V2.
with pending as (
 select i.id, v.invoice_id, v.catalog_revision,
   v.quote_core is distinct from subscription_v2.invoice_quote_core(i) as drift
 from public.invoices i left join subscription_v2.invoice_versions v on v.invoice_id=i.id
 where i.status='pending'
), eligible as (
 select sh.id, coalesce(sh.main_shop_id,sh.id) as main_id,s.plan,
   to_jsonb(public.plan_for_shop(sh.id,s.plan)) as effective_plan,
   greatest(case when s.status='trial' then s.trial_ends_at end,
     case when s.status='active' then s.period_end+interval '7 days' end,s.temp_until) as until_at
 from public.shops sh cross join lateral public.effective_subscription(sh.id,now()) s
 where sh.deleted_at is null and s.plan is not null
   and public.sub_state(sh.id,now()) in ('active','trial','grace')
)
select (select count(*) from pending) as pending_invoices,
 (select count(*) from pending where invoice_id is null) as missing_invoice_versions,
 (select count(*) from pending where invoice_id is not null and catalog_revision is null) as unresolved_revisions,
 (select count(*) from pending where invoice_id is not null and drift) as quote_core_drift,
 (select count(*) from public.invoices i join subscription_v2.legacy_pending_invoice_terms l on l.invoice_id=i.id
   where i.status='pending' and l.quoted_terms is distinct from subscription_v2.invoice_terms(i)) as legacy_quote_drift,
 (select count(*) from eligible) as eligible_shops,
 (select count(*) from eligible e left join subscription_v2.entitlement_pins p
   on p.shop_id=e.id and p.main_shop_id=e.main_id and p.plan_key=e.plan and p.valid_from<=now() and p.valid_until>now()
   where p.shop_id is null) as missing_current_pins,
 (select count(*) from eligible e join subscription_v2.entitlement_pins p
   on p.shop_id=e.id and p.main_shop_id=e.main_id and p.plan_key=e.plan and p.valid_from<=now() and p.valid_until>now()
   where p.effective_plan is distinct from e.effective_plan) as stale_effective_pins,
 (select count(*) from eligible where until_at>now()) as projected_pins,
 (select count(*) from eligible where until_at is null or until_at<=now()) as invalid_bounds,
 (select count(*) from eligible e where not exists(select 1 from subscription_v2.plan_versions v
   where v.plan_key=e.plan and v.revision=1)) as missing_baseline,
 (select count(*) from eligible where effective_plan is null or effective_plan->>'key' is distinct from plan
   or jsonb_typeof(effective_plan->'features') is distinct from 'array') as malformed_plan,
 (select count(*) from subscription_v2.paid_periods) as paid_periods,
 (select v2_enabled from subscription_v2.release_gate where singleton) as gate_enabled;
