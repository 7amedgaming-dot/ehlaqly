-- Private candidate resolver; use only inside a locked, gated cutover after fresh pin capture.
-- This is not the final activation or a subscription mutation.
create function subscription_v2.same_price_destinations(p_at timestamptz)
returns table(shop_id uuid, main_shop_id uuid, legacy_key text, legacy_revision integer,
  target_key text, target_revision integer, monthly_egp numeric, annual_egp numeric,
  legacy_valid_until timestamptz, legacy_terms jsonb, target_terms jsonb)
language sql stable security invoker set search_path=pg_catalog as $fn$
 with latest as (
   select distinct on (v.plan_key) v.plan_key,v.revision,v.source_key,v.snapshot
   from subscription_v2.plan_versions v where v.state='draft'
   order by v.plan_key,v.revision desc
 ), target as (
   select v.*,
     (subscription_v2.quote_version(v.plan_key,v.revision,'month',p_at)->>'egp_full')::numeric as m,
     (subscription_v2.quote_version(v.plan_key,v.revision,'year',p_at)->>'egp_full')::numeric as y
   from latest v
 ), eligible as (
   select pin.*, (public.plan_quote(pin.plan_key,'month')->>'egp_full')::numeric as m,
     (public.plan_quote(pin.plan_key,'year')->>'egp_full')::numeric as y
   from subscription_v2.entitlement_pins pin
   join public.plans pl on pl.key=pin.plan_key and pl.active
   join public.shops sh on sh.id=pin.shop_id and sh.deleted_at is null
      and pin.main_shop_id=coalesce(sh.main_shop_id,sh.id)
   cross join lateral public.effective_subscription(sh.id,p_at) s
   where pin.plan_key=s.plan and pin.valid_from<=p_at and p_at<pin.valid_until
     and public.sub_state(sh.id,p_at) in ('active','trial','grace')
     and pin.effective_plan=to_jsonb(public.plan_for_shop(sh.id,s.plan))
 )
 select e.shop_id,e.main_shop_id,e.plan_key,e.revision,t.plan_key,t.revision,e.m,e.y,
   e.valid_until,e.effective_plan,t.snapshot
 from eligible e
 join target t on t.m=e.m and t.y=e.y and t.source_key=e.plan_key
 where (select count(*) from target v where v.m=e.m and v.y=e.y)=1
   and p_at is not null
   and exists(select 1 from subscription_v2.release_gate g where g.singleton and not g.v2_enabled)
   and not exists(select 1 from subscription_v2.offer_versions)
$fn$;
revoke all on function subscription_v2.same_price_destinations(timestamptz)
  from public, anon, authenticated, service_role;
