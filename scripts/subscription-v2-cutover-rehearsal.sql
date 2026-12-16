-- STAGING ONLY: verify the retired bulk cutover cannot be run, even if the old
-- gate constraint is removed. All changes in the inner block are rolled back.
do $rehearsal$
declare refused boolean := false; report jsonb;
begin
  report := subscription_v2.run_cutover(false);
  if (report->>'cancelled')::boolean is distinct from true then
    raise exception 'Legacy cutover retirement migration is missing';
  end if;
  begin
    alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check;
    perform subscription_v2.run_cutover(true);
    raise exception 'Retired cutover unexpectedly succeeded';
  exception when sqlstate '55000' then
    if sqlerrm <> 'Legacy cutover cancelled: existing shops must remain unchanged' then raise; end if;
    refused := true;
  end;
  if not refused or (select v2_enabled from subscription_v2.release_gate where singleton) is distinct from false
    or exists (select 1 from subscription_v2.shop_transitions)
    or not exists (select 1 from pg_constraint where conname = 'release_gate_v2_enabled_check')
  then raise exception 'Retired cutover guard failed'; end if;
end $rehearsal$;
