-- A restored environment can contain the function and migration history without the auth trigger.
-- Leave the existing trigger in place when it was provisioned by the original migration.
do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'auth.users'::regclass and tgname = 'block_alias_signup'
  ) then
    create constraint trigger block_alias_signup after insert on auth.users
      deferrable initially deferred for each row execute function public.auth_block_alias_signup();
  end if;
end;
$$;
