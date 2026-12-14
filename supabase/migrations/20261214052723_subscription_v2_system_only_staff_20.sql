-- Subscription V2: owner decision 2026-12-14, System Only allows 20 staff and 20 chairs.
-- Draft only (V2 gate stays off); the live public.plans 'system' row is unchanged.
-- Plan versions are immutable, so the correction is a new revision of the draft.
insert into subscription_v2.plan_versions
  (plan_key, revision, source_key, state, snapshot, included_shops, annual_months, quota_basis)
select plan_key, 3, source_key, state,
  snapshot || jsonb_build_object('max_staff', 20, 'max_chairs', 20),
  included_shops, annual_months, quota_basis
from subscription_v2.plan_versions
where plan_key = 'system' and revision = 2 and state = 'draft';

do $$
begin
  if not exists (select 1 from subscription_v2.plan_versions where plan_key = 'system' and revision = 3) then
    raise exception 'System Only draft revision 2 is missing';
  end if;
end $$;
