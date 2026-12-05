-- R27.4 least privilege (phase 15). The grants matrix test in db.billing.test.ts («least privilege») found four
-- trigger functions that browser roles could still execute. A trigger function can't be called directly, but the
-- rule for internal helpers is the same everywhere: revoked from public, anon and authenticated. Triggers keep
-- working (EXECUTE is checked when a trigger is created, not when it fires).
do $$
declare f text;
begin
  foreach f in array array['block_anonymous_staff()', 'one_active_per_phone()', 'campaign_coupon_amount_guard()', 'shops_ref_code()'] loop
    if to_regprocedure(f) is not null then
      execute format('revoke all on function %s from public', f);
      if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
      if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    end if;
  end loop;
end $$;

-- Admin functions are for signed-in admins only. Each checks is_admin() / platform_can() inside, but 18 of them
-- were still executable by signed-out visitors (Supabase's default grant). The roles that could run one before
-- (authenticated, service_role) are granted it explicitly first, so revoking PUBLIC takes nothing from them.
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as f, p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'admin\_%' loop
    if exists (select 1 from pg_roles where rolname = 'authenticated') and has_function_privilege('authenticated', r.oid, 'execute') then
      execute format('grant execute on function %s to authenticated', r.f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') and has_function_privilege('service_role', r.oid, 'execute') then
      execute format('grant execute on function %s to service_role', r.f);
    end if;
    execute format('revoke all on function %s from public', r.f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', r.f); end if;
  end loop;
end $$;
