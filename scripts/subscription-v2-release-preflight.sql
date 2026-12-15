-- Subscription V2 release preflight: aggregate-only, read-only.
-- While the release gate is OFF, all six latest private drafts must match
-- the owner's approved terms. Never use this script to activate offers.
with expected(plan_key,monthly_egp,annual_egp,bookings,staff,shops) as (
  values ('startup',300,3000,30,2,1),('start',500,5000,100,5,1),
         ('plus',1000,10000,300,10,1),('pro',2000,20000,1000,15,1),
         ('chain',5000,50000,1000,50,3),('system',150,1500,null::int,20,1)
), latest as (
  select distinct on (plan_key) * from subscription_v2.plan_versions
  where state='draft' order by plan_key,revision desc
), actual as (
  select plan_key,(subscription_v2.quote_version(plan_key,revision,'month',now())->>'egp')::int monthly_egp,
    (subscription_v2.quote_version(plan_key,revision,'year',now())->>'egp')::int annual_egp,
    (snapshot->>'monthly_tickets')::int bookings,(snapshot->>'max_staff')::int staff,included_shops shops
  from latest
), expected_addons(quantity,egp) as (
  values (10,100),(25,200),(50,350),(100,600),(250,1000),(500,1500)
), actual_addons as (
  select quantity,egp from subscription_v2.quota_addon_options where state='draft'
)
select
  not exists(select * from expected except select * from actual)
    and not exists(select * from actual except select * from expected) as draft_terms_match,
  not exists(select * from expected_addons except select * from actual_addons)
    and not exists(select * from actual_addons except select * from expected_addons) as addon_terms_match,
  (select (snapshot->>'max_chairs')::int=20 from latest where plan_key='system') as system_chairs_match,
  (select (snapshot->>'branch_usd')::numeric*50=1500 from latest where plan_key='chain') as branch_price_match,
  (select count(*)=6 and bool_and(snapshot->>'active'='false' and snapshot->>'signup_hidden'='true') from latest) as drafts_hidden,
  (select count(*)=1 and bool_and(not v2_enabled) from subscription_v2.release_gate) as gate_off,
  (select count(*)=0 from subscription_v2.offer_versions) as no_selected_offers,
  (select count(*)=4 from public.plans where active) as legacy_catalog_preserved;
