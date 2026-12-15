-- Q-02 same-price transition preflight. Read-only; never publish or migrate.
-- Use the full standard recurring quote, never the introductory/discounted invoice.
with at_time as (select statement_timestamp() as at_),
latest as (
 select distinct on (plan_key) plan_key, revision, source_key, snapshot
 from subscription_v2.plan_versions where state='draft' order by plan_key,revision desc
), target as (
 select l.*, (subscription_v2.quote_version(plan_key,revision,'month',at_)->>'egp_full')::numeric as month_egp,
 (subscription_v2.quote_version(plan_key,revision,'year',at_)->>'egp_full')::numeric as year_egp
 from latest l cross join at_time
), eligible as (
 select sh.id, coalesce(sh.main_shop_id,sh.id) as main_id,s.plan,s.cycle,
 p.active as legacy_active, to_jsonb(public.plan_for_shop(sh.id,s.plan)) as terms,
 case when p.active then (public.plan_quote(s.plan,'month')->>'egp_full')::numeric end as month_egp,
 case when p.active then (public.plan_quote(s.plan,'year')->>'egp_full')::numeric end as year_egp
 from public.shops sh cross join at_time
 cross join lateral public.effective_subscription(sh.id,at_) s
 left join public.plans p on p.key=s.plan
 where sh.deleted_at is null and s.plan is not null
 and public.sub_state(sh.id,at_) in ('active','trial','grace')
), matched as (
 select e.*, m.n, m.target_key, m.target_revision, m.source_key, m.target_terms
 from eligible e cross join lateral (
 select count(*) as n, min(t.plan_key) as target_key, min(t.revision) as target_revision,
 min(t.source_key) as source_key, (jsonb_agg(t.snapshot order by t.plan_key,t.revision)->0) as target_terms
 from target t where t.month_egp=e.month_egp and t.year_egp=e.year_egp
 ) m
)
select plan as legacy_plan,month_egp,year_egp,
 case when n=1 then target_key end as target_plan,
 case when n=1 then target_revision end as target_revision,
 count(*) as shops,count(*) filter(where id=main_id) as main_shops,
 count(*) filter(where n<>1 or legacy_active is distinct from true or cycle not in ('month','year') or cycle is null) as unmatched_or_invalid,
 count(*) filter(where n=1 and source_key is distinct from plan) as source_mismatch,
 count(*) filter(where n=1 and (
  ((target_terms->>'monthly_tickets') is not null and ((terms->>'monthly_tickets') is null or (terms->>'monthly_tickets')::int>(target_terms->>'monthly_tickets')::int))
  or ((target_terms->>'max_staff') is not null and ((terms->>'max_staff') is null or (terms->>'max_staff')::int>(target_terms->>'max_staff')::int))
  or ((target_terms->>'max_chairs') is not null and ((terms->>'max_chairs') is null or (terms->>'max_chairs')::int>(target_terms->>'max_chairs')::int))
  or not coalesce((target_terms->'features') @> (terms->'features'),false)
 )) as rights_review_required,
 (select v2_enabled from subscription_v2.release_gate where singleton) as gate_enabled
from matched group by plan,month_egp,year_egp,n,target_key,target_revision
order by month_egp nulls last,plan;
