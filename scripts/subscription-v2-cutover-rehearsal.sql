-- STAGING ONLY: run the real V2 cutover end to end, then undo all of it. Never run on production and never
-- remove the rollback. It holds locks on the billing tables for the length of the run.
do $rehearsal$
declare report jsonb; ran boolean := false;
begin
  begin
    alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check;
    report := subscription_v2.run_cutover(true);
    ran := true;
    raise exception using errcode = 'ZV202', message = 'Expected rehearsal rollback';
  exception when sqlstate 'ZV202' then null;
  end;
  if not ran or (select v2_enabled from subscription_v2.release_gate where singleton) is distinct from false
     or exists (select 1 from subscription_v2.shop_transitions) or exists (select 1 from subscription_v2.offer_versions)
     or not exists (select 1 from pg_constraint where conname = 'release_gate_v2_enabled_check')
  then raise exception 'Rehearsal leaked changes'; end if;
  raise notice 'Cutover rehearsal OK (rolled back): %', report;
end $rehearsal$;
