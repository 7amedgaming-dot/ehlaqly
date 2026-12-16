-- Owner decision 2026-12-16 (#501): all existing shops must remain unchanged.
-- This forward migration retires the old bulk cutover. Neither mode may write
-- to shops, subscriptions, plans, invoices, or private entitlement snapshots.
-- The existing release gate remains closed. New-shop-only rollout is separate.
create or replace function subscription_v2.run_cutover(p_apply boolean) returns jsonb
language plpgsql security invoker set search_path = pg_catalog as $$
begin
  if p_apply is null then
    raise exception 'Say whether to apply the cutover' using errcode = '22004';
  end if;
  if p_apply then
    raise exception 'Legacy cutover cancelled: existing shops must remain unchanged'
      using errcode = '55000';
  end if;
  return jsonb_build_object('applied', false, 'cancelled', true,
    'blockers', jsonb_build_array('legacy_cutover_cancelled'),
    'v2_enabled', (select v2_enabled from subscription_v2.release_gate where singleton));
end $$;

revoke all on function subscription_v2.run_cutover(boolean)
  from public, anon, authenticated, service_role;
