-- Subscription V2 phase 02a: immutable legacy and proposed catalog snapshots.
-- This migration is deliberately inert: public.plans, subscriptions, invoices,
-- existing RPCs and grants are unchanged. A later, separately tested release
-- will pin effective versions and switch the public catalog after approval.
create schema subscription_v2;
revoke all on schema subscription_v2 from public, anon, authenticated, service_role;

create table subscription_v2.plan_versions (
  plan_key text not null,
  revision integer not null check (revision > 0),
  source_key text not null,
  state text not null check (state in ('legacy_snapshot', 'draft')),
  snapshot jsonb not null,
  included_shops integer not null check (included_shops >= 1),
  annual_months integer not null check (annual_months between 1 and 12),
  quota_basis text not null check (quota_basis in ('cairo_calendar_month', 'pending_approval')),
  created_at timestamptz not null default now(),
  primary key (plan_key, revision),
  check ((jsonb_typeof(snapshot) = 'object' and snapshot->>'key' = plan_key
    and jsonb_typeof(snapshot->'usd') = 'number'
    and (snapshot->>'usd')::numeric > 0
    and jsonb_typeof(snapshot->'features') = 'array') is true),
  check (state <> 'draft' or
    ((snapshot->'active' = 'false'::jsonb and snapshot->'signup_hidden' = 'true'::jsonb) is true))
);
alter table subscription_v2.plan_versions enable row level security;
revoke all on table subscription_v2.plan_versions from public, anon, authenticated, service_role;

-- Preserve actual database configuration, including retired plans, feature flags,
-- discount, staff/chair limits and historic plan keys. This is not a per-shop
-- entitlement pin: overrides and pending invoice terms must be resolved at cutover.
insert into subscription_v2.plan_versions
  (plan_key, revision, source_key, state, snapshot, included_shops, annual_months, quota_basis)
select p.key, 1, p.key, 'legacy_snapshot', to_jsonb(p), 1, 10, 'cairo_calendar_month'
from public.plans p;

-- Do not silently seed incomplete drafts if the expected live keys are missing.
do $$
begin
  if (select count(*) from public.plans where key in ('start','pro','chain','system')) <> 4 then
    raise exception 'Subscription V2 requires the four existing plan keys';
  end if;
end $$;

-- Same price units as public.plans (fixed EGP rate 50 in plan_quote).
-- Draft-only commercial proposals: staff limits, Plus name, annual multiplier,
-- branch price and feature split. Retain inherited chair limits until approved.
-- The draft records are private and cannot be ordered via existing checkout.
with target(plan_key, source_key, name_ar, name_en, usd, tickets, staff, sort, shops, branch_usd) as (
  values
    ('startup','start','ستارت أب','Ehlaqly Startup', 6, 30, 2, 1, 1, null::integer),
    ('start','start','الأساسي','Ehlaqly Basic', 10, 100, 5, 2, 1, null::integer),
    ('plus','pro','بلس','Ehlaqly Plus', 20, 300, 10, 3, 1, null::integer),
    ('pro','pro','الاحترافي','Ehlaqly Pro', 40, 1000, 15, 4, 1, null::integer),
    ('chain','chain','بيزنس','Ehlaqly Business', 100, 1000, 50, 5, 3, 30),
    ('system','system','سيستم فقط','Ehlaqly System Only', 3, null::integer, 5, 0, 1, null::integer)
)
insert into subscription_v2.plan_versions
  (plan_key, revision, source_key, state, snapshot, included_shops, annual_months, quota_basis)
select t.plan_key, 2, t.source_key, 'draft',
  to_jsonb(p) || jsonb_build_object(
    'key', t.plan_key, 'name', t.name_ar, 'name_en', t.name_en,
    'usd', t.usd, 'monthly_tickets', t.tickets, 'max_staff', t.staff,
    'sort', t.sort, 'branch_usd', t.branch_usd,
    'active', false, 'signup_hidden', true
  ), t.shops, 10, 'pending_approval'
from target t join public.plans p on p.key = t.source_key;

-- A correction is a new revision, not an in-place rewrite of old terms.
-- Release/activation metadata must live separately in the subsequent cutover.
create function subscription_v2.reject_version_edit() returns trigger
language plpgsql security invoker set search_path = pg_catalog as $$
begin
  raise exception 'Plan versions are immutable; create a new revision' using errcode = '55000';
end $$;
revoke all on function subscription_v2.reject_version_edit() from public, anon, authenticated, service_role;
create trigger plan_versions_immutable
before update or delete on subscription_v2.plan_versions
for each row execute function subscription_v2.reject_version_edit();
