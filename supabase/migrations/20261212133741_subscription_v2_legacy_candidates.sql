-- Subscription V2 phase 02b: prepare shop-specific legacy entitlement and
-- pending-invoice candidates. No public billing rules or data are changed.
-- These candidates MUST be refreshed/reconciled in the future cutover
-- transaction; they are not yet the effective entitlements of any shop.
create table subscription_v2.release_gate (
  singleton boolean primary key default true check (singleton),
  v2_enabled boolean not null default false check (not v2_enabled),
  last_capture_at timestamptz
);
insert into subscription_v2.release_gate(singleton) values(true);

create table subscription_v2.legacy_subscription_candidates (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  main_shop_id uuid not null,
  plan_key text not null,
  catalog_revision integer not null default 1 check (catalog_revision = 1),
  effective_terms jsonb not null check (jsonb_typeof(effective_terms) = 'object'),
  captured_at timestamptz not null,
  foreign key (plan_key,catalog_revision) references subscription_v2.plan_versions(plan_key,revision)
);
create table subscription_v2.legacy_pending_invoice_terms (
  invoice_id uuid primary key references public.invoices(id) on delete cascade,
  plan_key text not null,
  catalog_revision integer not null default 1 check (catalog_revision = 1),
  quoted_terms jsonb not null check (jsonb_typeof(quoted_terms) = 'object'),
  captured_at timestamptz not null,
  foreign key (plan_key,catalog_revision) references subscription_v2.plan_versions(plan_key,revision)
);
alter table subscription_v2.release_gate enable row level security;
alter table subscription_v2.legacy_subscription_candidates enable row level security;
alter table subscription_v2.legacy_pending_invoice_terms enable row level security;
revoke all on subscription_v2.release_gate, subscription_v2.legacy_subscription_candidates,
  subscription_v2.legacy_pending_invoice_terms from public, anon, authenticated, service_role;

-- Capture ONLY the existing invoice's own terms, never re-quote from today's
-- plan price. No payer, receipt, reference, payment destination or customer data.
create function subscription_v2.invoice_terms(i public.invoices) returns jsonb
language sql stable security invoker set search_path = pg_catalog set timezone = 'UTC' as $$
  select jsonb_build_object(
    'shop_id', i.shop_id, 'plan', i.plan, 'cycle', i.cycle, 'kind', i.kind,
    'egp', i.egp, 'usd', i.usd, 'usd_full', i.usd_full, 'egp_per_usd', i.egp_per_usd,
    'rate_date', i.rate_date, 'discount_pct', i.discount_pct, 'coupon_pct', i.coupon_pct,
    'coupon_amount', i.coupon_amount, 'ref_credits', i.ref_credits, 'free_months', i.free_months,
    'plan_change', i.plan_change, 'change_from_plan', i.change_from_plan,
    'change_from_end', i.change_from_end, 'period_start', i.period_start, 'period_end', i.period_end,
    'is_renewal', i.is_renewal, 'auto_renew', i.auto_renew, 'branch_ids', i.branch_ids
  )
$$;

create function subscription_v2.capture_legacy_candidates() returns jsonb
language plpgsql security invoker set search_path = pg_catalog as $$
declare captured timestamptz := statement_timestamp(); shops_count int; invoices_count int; changed_quotes int;
begin
  perform 1 from subscription_v2.release_gate where singleton and not v2_enabled for update;
  if not found then raise exception 'Legacy capture is unavailable' using errcode='55000'; end if;

  -- Use the same effective subscription and per-shop override logic as the live
  -- desk. Branches retain independent limits and their own paid/paused state.
  insert into subscription_v2.legacy_subscription_candidates
    (shop_id,main_shop_id,plan_key,effective_terms,captured_at)
  select sh.id, coalesce(sh.main_shop_id,sh.id), s.plan,
    jsonb_build_object(
      'plan',to_jsonb(public.plan_for_shop(sh.id,s.plan)),
      'cycle',s.cycle,'status',s.status,'trial_ends_at',s.trial_ends_at,
      'period_end',s.period_end,'temp_until',s.temp_until,
      'next_plan_invoice',s.next_plan_invoice,'branch_status',sh.branch_status,
      'branch_paid_until',sh.branch_paid_until
    ),captured
  from public.shops sh
  cross join lateral public.effective_subscription(sh.id,captured) s
  where sh.deleted_at is null and s.plan is not null
  on conflict (shop_id) do update set
    main_shop_id=excluded.main_shop_id,plan_key=excluded.plan_key,
    effective_terms=excluded.effective_terms,captured_at=excluded.captured_at;
  get diagnostics shops_count = row_count;
  -- Remove obsolete PRIVATE candidates only; no public shop/subscription deletion.
  delete from subscription_v2.legacy_subscription_candidates where captured_at < captured;

  -- First observed pending quote is retained across repeated captures. Drift is
  -- reported, not silently overwritten; future cutover must resolve it.
  insert into subscription_v2.legacy_pending_invoice_terms(invoice_id,plan_key,quoted_terms,captured_at)
  select i.id,i.plan,subscription_v2.invoice_terms(i),captured
  from public.invoices i where i.status='pending'
  on conflict(invoice_id) do nothing;
  get diagnostics invoices_count = row_count;
  select count(*)::int into changed_quotes from public.invoices i
    join subscription_v2.legacy_pending_invoice_terms q on q.invoice_id=i.id
    where i.status='pending' and q.quoted_terms is distinct from subscription_v2.invoice_terms(i);
  update subscription_v2.release_gate set last_capture_at=captured where singleton;
  return jsonb_build_object('shop_candidates',shops_count,'new_pending_quotes',invoices_count,
    'changed_pending_quotes',changed_quotes,'v2_enabled',false);
end $$;
revoke all on function subscription_v2.invoice_terms(public.invoices),
  subscription_v2.capture_legacy_candidates() from public, anon, authenticated, service_role;

select subscription_v2.capture_legacy_candidates();
