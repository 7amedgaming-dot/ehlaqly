-- V2 02b-2b part 1: retain invoice quote terms when orders are created.
-- The release gate remains hard-disabled. This does not activate draft plans,
-- change amounts, settle a payment, renew a subscription, or switch a pin.
create table subscription_v2.invoice_versions (
  invoice_id uuid primary key references public.invoices(id) on delete cascade,
  plan_key text not null,
  catalog_revision integer,
  observed_plan jsonb not null,
  quote_core jsonb not null,
  source text not null check (source in ('legacy_observed','checkout_observed')),
  captured_at timestamptz not null default statement_timestamp(),
  foreign key (plan_key,catalog_revision) references subscription_v2.plan_versions(plan_key,revision),
  check ((jsonb_typeof(observed_plan)='object' and observed_plan->>'key'=plan_key) is true),
  check ((jsonb_typeof(quote_core)='object' and quote_core->>'plan'=plan_key) is true)
);
alter table subscription_v2.invoice_versions enable row level security;
revoke all on subscription_v2.invoice_versions from public,anon,authenticated,service_role;

-- Settlement legitimately sets/extends these two timestamps. Financial quote
-- fields and the target plan, branch IDs and originating period remain fixed.
create function subscription_v2.invoice_quote_core(i public.invoices) returns jsonb
language sql stable security invoker set search_path = pg_catalog as $$
  select subscription_v2.invoice_terms(i) - array['period_start','period_end']::text[]
$$;
revoke all on function subscription_v2.invoice_quote_core(public.invoices)
  from public,anon,authenticated,service_role;

-- Capture only a matching immutable baseline revision; NULL explicitly means
-- the live catalog has been edited since that baseline. The quote itself always
-- comes from the invoice, not from a re-price. Legacy observations are NOT
-- claimed to reconstruct the historical entitlement at original checkout.
insert into subscription_v2.invoice_versions
  (invoice_id,plan_key,catalog_revision,observed_plan,quote_core,source)
select i.id,i.plan,v.revision,to_jsonb(public.plan_for_shop(i.shop_id,i.plan)),
       coalesce(old.quoted_terms - array['period_start','period_end']::text[],
                subscription_v2.invoice_quote_core(i)),'legacy_observed'
from public.invoices i
join public.plans p on p.key=i.plan
left join subscription_v2.legacy_pending_invoice_terms old on old.invoice_id=i.id
left join subscription_v2.plan_versions v on v.plan_key=p.key and v.revision=1
  and v.snapshot=to_jsonb(p)
where i.status='pending';

-- This is a trigger, not a callable API. It uses the already-authorized
-- invoice insert and captures the server-written row, with a fixed search path.
create function subscription_v2.capture_invoice_version() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare p public.plans; rev integer;
begin
  select * into p from public.plans where key=new.plan;
  select v.revision into rev from subscription_v2.plan_versions v
    where v.plan_key=new.plan and v.revision=1 and v.snapshot=to_jsonb(p);
  insert into subscription_v2.invoice_versions
    (invoice_id,plan_key,catalog_revision,observed_plan,quote_core,source)
  values(new.id,new.plan,rev,to_jsonb(public.plan_for_shop(new.shop_id,new.plan)),
    subscription_v2.invoice_quote_core(new),'checkout_observed');
  return new;
end $$;
revoke all on function subscription_v2.capture_invoice_version()
  from public,anon,authenticated,service_role;
create trigger subscription_v2_capture_invoice_version after insert on public.invoices
  for each row execute function subscription_v2.capture_invoice_version();

-- Preserve source terms even if the invoice later settles, fails or is voided.
-- Deletes via the parent invoice FK cascade remain allowed for account erasure.
create function subscription_v2.reject_invoice_version_update() returns trigger
language plpgsql security invoker set search_path = pg_catalog as $$
begin
  raise exception 'Invoice version observations are immutable' using errcode='55000';
end $$;
revoke all on function subscription_v2.reject_invoice_version_update()
  from public,anon,authenticated,service_role;
create trigger invoice_versions_immutable before update on subscription_v2.invoice_versions
  for each row execute function subscription_v2.reject_invoice_version_update();

-- Future cutover guard. OFF is exact legacy behavior, including existing
-- refunds and payment approval. Once enabled, a payment cannot silently settle
-- with a missing/unresolved revision or modified financial quote. This guard
-- is NOT the final V2 checkout or entitlement-pin lifecycle implementation.
create function subscription_v2.guard_invoice_version() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare v subscription_v2.invoice_versions;
begin
  if old.status is distinct from 'pending' or new.status is distinct from 'paid'
     or not exists(select 1 from subscription_v2.release_gate where singleton and v2_enabled)
  then return new; end if;
  select * into v from subscription_v2.invoice_versions where invoice_id=old.id;
  if not found or v.catalog_revision is null
     or v.quote_core is distinct from subscription_v2.invoice_quote_core(old)
     or v.quote_core is distinct from subscription_v2.invoice_quote_core(new)
  then raise exception 'راجع شروط طلب الدفع قبل التأكيد.' using errcode='P0001',hint='invoice_version_review'; end if;
  return new;
end $$;
revoke all on function subscription_v2.guard_invoice_version()
  from public,anon,authenticated,service_role;
create trigger subscription_v2_guard_invoice_version before update of status on public.invoices
  for each row execute function subscription_v2.guard_invoice_version();
