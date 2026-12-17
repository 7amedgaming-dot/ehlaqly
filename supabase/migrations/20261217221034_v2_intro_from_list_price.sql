-- Owner 2026-12-18 (#501): the first-paid-month 50% is taken from the ORIGINAL price (list_usd), not stacked
-- on the tier discount. Basic: list 500, plan 450, first paid month 250 (not 225). Business: 5000 / 3750 / 2500.
-- Capped at the plan price, so a plan without an intro (discount_pct 0) still charges its own price.
-- Invoices already made keep their amount. The rest is quote_version as in
-- 20261217211307_subscription_v2_tier_discounts_move_existing_shops.sql.

create or replace function subscription_v2.quote_version(p_plan text,p_revision int,p_cycle text,p_at timestamptz)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare v subscription_v2.plan_versions; pl public.plans; full_ int; intro numeric; fixed_rate constant numeric:=50; list_ numeric;
begin
  select * into v from subscription_v2.plan_versions where plan_key=p_plan and revision=p_revision;
  if not found then raise exception 'إصدار الباقة مش موجود.' using errcode='P0001',hint='plan_not_found'; end if;
  if p_cycle is null or p_cycle not in ('month','year') or p_at is null then
    raise exception 'المدة مش مظبوطة.' using errcode='P0001';
  end if;
  pl:=jsonb_populate_record(null::public.plans,v.snapshot);
  full_:=case when p_cycle='year' then pl.usd*v.annual_months else pl.usd end;
  intro:=least(pl.usd::numeric,round(coalesce((v.snapshot->>'list_usd')::numeric,pl.usd)*(100-pl.discount_pct)/100.0,2));
  list_:=(v.snapshot->>'list_usd')::numeric*case when p_cycle='year' then v.annual_months else 1 end;
  if list_<=full_ then list_:=null; end if;
  return jsonb_build_object('plan',pl.key,'name',pl.name,'cycle',p_cycle,'usd',full_,
    'usd_full',full_,'discount_pct',0,'intro_pct',case when p_cycle='month' then pl.discount_pct else 0 end,
    'intro_usd',case when p_cycle='month' then intro end,'egp_per_usd',fixed_rate,'rate_date',p_at,
    'egp',(full_*fixed_rate)::int,'egp_full',(full_*fixed_rate)::int,
    'intro_egp',case when p_cycle='month' then (ceil(intro*fixed_rate/5)*5)::int end,
    'list_egp',(list_*fixed_rate)::int,'list_pct',round(100-full_*100/list_)::int,
    'period_end',public.add_period(p_at,p_cycle));
end $$;
revoke all on function subscription_v2.quote_version(text,int,text,timestamptz) from public,anon,authenticated,service_role;
