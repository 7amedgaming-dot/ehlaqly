-- V2 02b-2b-2a: explicit immutable version selection for future offers.
-- Gate is hard-disabled by earlier migration. No selected offers are seeded,
-- no public catalog row is changed, and no invoice is created or paid.
create table subscription_v2.offer_versions (
  plan_key text primary key,
  revision integer not null,
  selected_at timestamptz not null default statement_timestamp(),
  foreign key (plan_key,revision) references subscription_v2.plan_versions(plan_key,revision)
);
alter table subscription_v2.offer_versions enable row level security;
revoke all on subscription_v2.offer_versions from public,anon,authenticated,service_role;

-- Same fixed EGP rate and price rounding as legacy plan_quote. An immutable
-- version owns its annual multiplier. Private preview only; a draft cannot
-- be ordered merely because its preview can be calculated.
create function subscription_v2.quote_version(p_plan text,p_revision int,p_cycle text,p_at timestamptz)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare v subscription_v2.plan_versions; pl public.plans; full_ int; intro numeric; fixed_rate constant numeric:=50;
begin
  select * into v from subscription_v2.plan_versions where plan_key=p_plan and revision=p_revision;
  if not found then raise exception 'إصدار الباقة مش موجود.' using errcode='P0001',hint='plan_not_found'; end if;
  if p_cycle is null or p_cycle not in ('month','year') or p_at is null then
    raise exception 'المدة مش مظبوطة.' using errcode='P0001';
  end if;
  pl:=jsonb_populate_record(null::public.plans,v.snapshot);
  full_:=case when p_cycle='year' then pl.usd*v.annual_months else pl.usd end;
  intro:=round(pl.usd*(100-pl.discount_pct)/100.0,2);
  return jsonb_build_object('plan',pl.key,'name',pl.name,'cycle',p_cycle,'usd',full_,
    'usd_full',full_,'discount_pct',0,'intro_pct',case when p_cycle='month' then pl.discount_pct else 0 end,
    'intro_usd',case when p_cycle='month' then intro end,'egp_per_usd',fixed_rate,'rate_date',p_at,
    'egp',(full_*fixed_rate)::int,'egp_full',(full_*fixed_rate)::int,
    'intro_egp',case when p_cycle='month' then (ceil(intro*fixed_rate/5)*5)::int end,
    'period_end',public.add_period(p_at,p_cycle));
end $$;

-- Only an exact approved offer may be quoted once V2 is enabled. Compare the
-- whole public row (except publication flags) against the immutable version.
-- This prevents admin edits or mismatched plan data from silently repricing a
-- version. A later admin workflow will create a new immutable revision.
create function subscription_v2.selected_offer_revision(p_plan text) returns int
language plpgsql stable security invoker set search_path=pg_catalog as $$
declare rev int;
begin
  select v.revision into rev from subscription_v2.offer_versions o
  join subscription_v2.plan_versions v on v.plan_key=o.plan_key and v.revision=o.revision
  join public.plans p on p.key=o.plan_key and p.active
  where o.plan_key=p_plan
    and (to_jsonb(p)-array['active','signup_hidden']::text[])
      =(v.snapshot-array['active','signup_hidden']::text[]);
  if rev is null then raise exception 'راجع إعدادات الباقة قبل الطلب.' using errcode='P0001',hint='invoice_version_review'; end if;
  return rev;
end $$;
revoke all on function subscription_v2.quote_version(text,int,text,timestamptz),
  subscription_v2.selected_offer_revision(text) from public,anon,authenticated,service_role;

-- Existing public signature and grants preserved; no pricing change while OFF.
create or replace function public.plan_quote(p_plan text,p_cycle text) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare pl plans; fixed_rate constant numeric:=50; full_ int; intro numeric; rev int;
begin
  if exists(select 1 from subscription_v2.release_gate where singleton and v2_enabled) then
    rev:=subscription_v2.selected_offer_revision(p_plan);
    return subscription_v2.quote_version(p_plan,rev,p_cycle,now());
  end if;
  select * into pl from plans where key=p_plan and active;
  if pl.key is null then raise exception 'الباقة دي مش موجودة.' using errcode='P0001'; end if;
  if p_cycle not in ('month','year') then raise exception 'المدة مش مظبوطة.' using errcode='P0001'; end if;
  full_:=case when p_cycle='year' then pl.usd*10 else pl.usd end;
  intro:=round(pl.usd*(100-pl.discount_pct)/100.0,2);
  return jsonb_build_object('plan',pl.key,'name',pl.name,'cycle',p_cycle,'usd',full_,'usd_full',full_,'discount_pct',0,
    'intro_pct',case when p_cycle='month' then pl.discount_pct else 0 end,
    'intro_usd',case when p_cycle='month' then intro end,'egp_per_usd',fixed_rate,'rate_date',now(),
    'egp',(full_*fixed_rate)::int,'egp_full',(full_*fixed_rate)::int,
    'intro_egp',case when p_cycle='month' then (ceil(intro*fixed_rate/5)*5)::int end,
    'period_end',add_period(now(),p_cycle));
end $$;

-- Target version selection must not accidentally capture a legacy pin for
-- the same plan key. The quote's money is still the exact server invoice row.
-- No behavior change while OFF: preserve the existing observation semantics.
create or replace function subscription_v2.capture_invoice_version() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare p public.plans; rev int; observed jsonb; o public.shop_plan_overrides;
begin
  select * into p from public.plans where key=new.plan;
  if exists(select 1 from subscription_v2.release_gate where singleton and v2_enabled) then
    rev:=subscription_v2.selected_offer_revision(new.plan);
    select v.snapshot into observed from subscription_v2.plan_versions v where v.plan_key=new.plan and v.revision=rev;
    select * into o from public.shop_plan_overrides where shop_id=new.shop_id;
    if found then
      observed:=observed||jsonb_build_object('max_staff',coalesce(o.max_staff,(observed->>'max_staff')::int),
        'max_chairs',coalesce(o.max_chairs,(observed->>'max_chairs')::int),
        'monthly_tickets',coalesce(o.monthly_tickets,(observed->>'monthly_tickets')::int));
    end if;
  else
    select v.revision into rev from subscription_v2.plan_versions v
      where v.plan_key=new.plan and v.revision=1 and v.snapshot=to_jsonb(p);
    observed:=to_jsonb(public.plan_for_shop(new.shop_id,new.plan));
  end if;
  insert into subscription_v2.invoice_versions(invoice_id,plan_key,catalog_revision,observed_plan,quote_core,source)
    values(new.id,new.plan,rev,observed,subscription_v2.invoice_quote_core(new),'checkout_observed');
  return new;
end $$;
revoke all on function subscription_v2.capture_invoice_version() from public,anon,authenticated,service_role;
