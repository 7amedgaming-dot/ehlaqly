-- V2 settlement phase: paid periods retain the invoice's exact version.
-- No legacy invoice is reinterpreted as a V2 period. Release remains OFF.
create table subscription_v2.paid_periods (
  invoice_id uuid primary key references subscription_v2.invoice_versions(invoice_id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  plan_key text not null,
  revision integer not null,
  valid_from timestamptz not null,
  valid_until timestamptz not null,
  settled_at timestamptz not null,
  foreign key (plan_key,revision) references subscription_v2.plan_versions(plan_key,revision),
  check (valid_until > valid_from)
);
create index paid_periods_shop_time on subscription_v2.paid_periods(shop_id,valid_from desc,settled_at desc);
alter table subscription_v2.paid_periods enable row level security;
revoke all on subscription_v2.paid_periods from public,anon,authenticated,service_role;

-- Invoked only by the existing authorized settlement path (or a database
-- owner). The prior guard checks the recorded financial quote before payment.
-- A branch-fee invoice must never grant or extend a main subscription period.
create function subscription_v2.record_paid_period() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare v subscription_v2.invoice_versions;
begin
  if old.status is distinct from 'pending' or new.status is distinct from 'paid'
     or new.kind is distinct from 'plan'
     or not exists(select 1 from subscription_v2.release_gate where singleton and v2_enabled)
  then return new; end if;
  select * into v from subscription_v2.invoice_versions where invoice_id=new.id;
  if not found or v.catalog_revision is null or v.plan_key<>new.plan
     or new.period_start is null or new.period_end is null or new.period_end<=new.period_start
     or new.settled_at is null
     or v.quote_core is distinct from subscription_v2.invoice_quote_core(new)
  then raise exception 'راجع شروط طلب الدفع قبل التأكيد.' using errcode='P0001',hint='invoice_version_review'; end if;
  insert into subscription_v2.paid_periods(invoice_id,shop_id,plan_key,revision,valid_from,valid_until,settled_at)
    values(new.id,new.shop_id,new.plan,v.catalog_revision,new.period_start,new.period_end,new.settled_at);
  return new;
end $$;
revoke all on function subscription_v2.record_paid_period() from public,anon,authenticated,service_role;
create trigger subscription_v2_record_paid_period after update of status on public.invoices
  for each row execute function subscription_v2.record_paid_period();

-- Latest effective paid interval wins when an upgrade overlaps a prior one.
-- A prepaid renewal does not take effect early. A different requested plan
-- cannot read the older overlapped interval. Grace and rewards beyond the
-- recorded paid end are intentionally deferred to the next lifecycle step.
create function subscription_v2.paid_plan_at(p_shop uuid,p_plan text,p_at timestamptz)
returns public.plans language sql stable security invoker set search_path=pg_catalog as $$
  select jsonb_populate_record(null::public.plans, v.observed_plan)
  from (
    select x.invoice_id,x.plan_key from subscription_v2.paid_periods x
    join public.invoices i on i.id=x.invoice_id and i.status='paid'
    join public.shops sh on sh.id=x.shop_id and sh.deleted_at is null
    where x.shop_id=p_shop and x.valid_from<=p_at and p_at<x.valid_until
    order by x.valid_from desc,x.settled_at desc,x.invoice_id desc limit 1
  ) chosen
  join subscription_v2.invoice_versions v on v.invoice_id=chosen.invoice_id
  where chosen.plan_key=p_plan
$$;
revoke all on function subscription_v2.paid_plan_at(uuid,text,timestamptz) from public,anon,authenticated,service_role;

-- A timestamp-aware internal resolver. No grants to API roles. While OFF it
-- uses exactly the existing catalog/override behavior. The paid period takes
-- precedence over the grandfathered pin when a paid renewal actually starts.
create function subscription_v2.plan_for_shop_at(p_shop uuid,p_plan text,p_at timestamptz)
returns public.plans language plpgsql stable security invoker set search_path=pg_catalog as $$
declare p public.plans; o public.shop_plan_overrides;
begin
  if exists(select 1 from subscription_v2.release_gate where singleton and v2_enabled) then
    p:=subscription_v2.paid_plan_at(p_shop,p_plan,p_at);
    if p.key is null then p:=subscription_v2.pinned_plan(p_shop,p_plan,p_at); end if;
  end if;
  if p.key is null then
    select * into p from public.plans where key=p_plan;
    if not found then return null; end if;
  end if;
  select * into o from public.shop_plan_overrides where shop_id=p_shop;
  if found then
    p.max_staff:=coalesce(o.max_staff,p.max_staff);
    p.max_chairs:=coalesce(o.max_chairs,p.max_chairs);
    p.monthly_tickets:=coalesce(o.monthly_tickets,p.monthly_tickets);
  end if;
  return p;
end $$;
revoke all on function subscription_v2.plan_for_shop_at(uuid,text,timestamptz) from public,anon,authenticated,service_role;

create or replace function public.plan_for_shop(p_shop uuid,p_plan text) returns public.plans
language plpgsql stable security definer set search_path=public as $$
begin
  return subscription_v2.plan_for_shop_at(p_shop,p_plan,now());
end $$;
revoke execute on function public.plan_for_shop(uuid,text) from public,anon,authenticated;

create or replace function public.ticket_limit(p_shop uuid,p_now timestamptz default now())
returns integer language sql stable security definer set search_path=public as $$
  select case when sub_state(p_shop,p_now) in ('none','ended') then 0
    else (select (subscription_v2.plan_for_shop_at(p_shop,s.plan,p_now)).monthly_tickets
          from effective_subscription(p_shop,p_now) s) end
$$;
