-- Subscription V2 phase 02b-2a. Prepare legacy entitlement pins and wire the
-- existing plan lookup behind the hard-disabled release gate. Checkout,
-- settlement, renewal and final atomic cutover are still separate work.
create table subscription_v2.entitlement_pins (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  main_shop_id uuid not null,
  plan_key text not null,
  revision integer not null,
  effective_plan jsonb not null,
  valid_from timestamptz not null,
  valid_until timestamptz not null,
  foreign key (plan_key, revision) references subscription_v2.plan_versions(plan_key,revision),
  check (valid_until > valid_from),
  check ((jsonb_typeof(effective_plan) = 'object'
    and effective_plan->>'key' = plan_key
    and jsonb_typeof(effective_plan->'features') = 'array') is true)
);
alter table subscription_v2.entitlement_pins enable row level security;
revoke all on subscription_v2.entitlement_pins from public, anon, authenticated, service_role;

-- Rebuild private preparation records while release is OFF. The final cutover
-- must run a fresh capture in a controlled transaction with billing writers
-- excluded, and handle any scheduled renewal, upgrade or reward extension.
-- Trial, paid and temporary/grace periods are captured using existing bounds;
-- ended/paused shops do not acquire new access merely by having a pin.
create function subscription_v2.prepare_legacy_pins() returns jsonb
language plpgsql security invoker set search_path = pg_catalog set timezone = 'UTC' as $$
declare report jsonb; captured timestamptz := statement_timestamp(); n integer;
begin
  report := subscription_v2.capture_legacy_candidates();
  if (report->>'changed_pending_quotes')::int <> 0 then
    raise exception 'Pending invoice terms changed; reconcile before preparing legacy pins' using errcode='55000';
  end if;
  -- This is preparation data only, not a source of truth until cutover.
  delete from subscription_v2.entitlement_pins;
  insert into subscription_v2.entitlement_pins
    (shop_id,main_shop_id,plan_key,revision,effective_plan,valid_from,valid_until)
  select c.shop_id,c.main_shop_id,c.plan_key,c.catalog_revision,c.effective_terms->'plan',captured,b.until_at
  from subscription_v2.legacy_subscription_candidates c
  cross join lateral (
    select greatest(
      case when c.effective_terms->>'status' = 'trial' then (c.effective_terms->>'trial_ends_at')::timestamptz end,
      case when c.effective_terms->>'status' = 'active' then (c.effective_terms->>'period_end')::timestamptz + interval '7 days' end,
      (c.effective_terms->>'temp_until')::timestamptz
    ) as until_at
  ) b
  where b.until_at > captured and public.sub_state(c.shop_id,captured) in ('active','trial','grace');
  get diagnostics n = row_count;
  return report || jsonb_build_object('prepared_pins',n);
end $$;

-- Private lookup with exact shop, business, requested plan and time binding.
-- Never infer the requested plan from a pin; a different upgrade/downgrade
-- target must be evaluated using its own version. Does not recurse into
-- effective_subscription (which itself uses plan_for_shop).
create function subscription_v2.pinned_plan(p_shop uuid,p_plan text,p_at timestamptz)
returns public.plans
language sql stable security invoker set search_path = pg_catalog as $$
  select jsonb_populate_record(null::public.plans,p.effective_plan)
  from subscription_v2.entitlement_pins p
  join public.shops sh on sh.id=p.shop_id
  where p.shop_id=p_shop and p.plan_key=p_plan
    and p.main_shop_id=coalesce(sh.main_shop_id,sh.id)
    and sh.deleted_at is null
    and p_at>=p.valid_from and p_at<p.valid_until
$$;
revoke all on function subscription_v2.prepare_legacy_pins(),
  subscription_v2.pinned_plan(uuid,text,timestamptz) from public, anon, authenticated, service_role;

-- Preserve the live function signature, permission boundary and override
-- semantics. With the hard-disabled gate, the existing catalog path is exact.
-- No new grants; plan_for_shop remains an internal privileged helper.
create or replace function public.plan_for_shop(p_shop uuid,p_plan text) returns public.plans
language plpgsql stable security definer set search_path = public as $$
declare p plans; o shop_plan_overrides;
begin
  if exists (select 1 from subscription_v2.release_gate where singleton and v2_enabled) then
    p := subscription_v2.pinned_plan(p_shop,p_plan,now());
  end if;
  if p.key is null then
    select * into p from plans where key=p_plan;
    if not found then return null; end if;
  end if;
  select * into o from shop_plan_overrides where shop_id=p_shop;
  if found then
    p.max_staff := coalesce(o.max_staff,p.max_staff);
    p.max_chairs := coalesce(o.max_chairs,p.max_chairs);
    p.monthly_tickets := coalesce(o.monthly_tickets,p.monthly_tickets);
  end if;
  return p;
end $$;
revoke execute on function public.plan_for_shop(uuid,text) from public, anon, authenticated;

select subscription_v2.prepare_legacy_pins();
