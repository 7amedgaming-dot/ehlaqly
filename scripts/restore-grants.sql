-- Run on the new database after public and subscription_v2 are restored without grants, before the grants of
-- the dump (docs/ROLLBACK_PLAN.md, scripts/restore-drill.sh). Supabase gives every object, and every future
-- one, to anon / authenticated / service_role; the dump can only add grants, so take those away first.
do $$ declare s text; k text; begin
  foreach s in array array['public', 'subscription_v2'] loop
    foreach k in array array['tables', 'sequences', 'functions'] loop
      execute format('revoke all on all %s in schema %I from anon, authenticated, service_role, public', k, s);
      execute format('alter default privileges for role postgres in schema %I revoke all on %s from anon, authenticated, service_role', s, k);
    end loop;
  end loop;
end $$;
-- closed by default (20261212005745_close_function_grants.sql); a dump of single schemas does not carry it
alter default privileges for role postgres revoke execute on functions from public;
