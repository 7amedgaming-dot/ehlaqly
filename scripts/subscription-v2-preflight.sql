-- Subscription V2 preflight. Read-only, aggregate-only; run on staging and production.
-- No user identifiers, payment references, receipt contents or secrets.
with catalog as (
  select key, name, usd*50 as month_egp, monthly_tickets, max_staff,
         max_chairs, branch_usd*50 as branch_month_egp, active, public_listing,
         referral_rewards, features
  from public.plans
), subscription_counts as (
  select plan, status, cycle, count(*) as total
  from public.subscriptions group by plan,status,cycle
), invoice_counts as (
  select kind,status,plan,count(*) as total
  from public.invoices group by kind,status,plan
), branch_counts as (
  select count(*) filter (where main_shop_id is not null and deleted_at is null and branch_status='active') as active_branches,
         count(*) filter (where main_shop_id is not null and deleted_at is null and branch_status='paused') as paused_branches,
         count(*) filter (where main_shop_id is not null and deleted_at is null and branch_status='archived') as archived_branches
  from public.shops
), dependencies as (
  select p.proname, pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prokind='f' and
    (p.prosrc ~* '\m(plans|plan_for_shop|shop_usage|ticket_limit|branch_fee_lines|month_key)\M')
), table_security as (
  select c.relname, c.relrowsecurity as rls_enabled
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname in ('plans','subscriptions','shop_usage','invoices','shop_plan_overrides','shops')
)
select jsonb_build_object(
 'catalog',(select jsonb_agg(to_jsonb(c) order by key) from catalog c),
 'subscriptions',(select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from subscription_counts s),
 'invoices',(select coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) from invoice_counts i),
 'branches',(select to_jsonb(b) from branch_counts b),
 'dependent_functions',(select coalesce(jsonb_agg(to_jsonb(d) order by proname,args),'[]'::jsonb) from dependencies d),
 'table_security',(select jsonb_agg(to_jsonb(t) order by relname) from table_security t)
) as subscription_v2_preflight;
