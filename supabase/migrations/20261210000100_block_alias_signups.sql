-- احلقلي: only our server makes phone accounts.
-- Phone accounts sign in with an address on @phone.ehlaqly.app (the demo account: @demo.ehlaqly.app).
-- Supabase's public sign-up is open (e-mail and Google need it), so anyone could start a sign-up with
-- such an address and hold a phone number they don't own. Our server makes these users through the
-- admin API with email_confirm, which confirms them inside the same transaction. So: at commit, a new
-- user on these domains that is still unconfirmed came from the public sign-up — refuse it.
-- Deferred to commit time so the admin API's insert-then-confirm passes.

create or replace function auth_block_alias_signup() returns trigger
language plpgsql security definer set search_path = public, auth as $$
declare
  r jsonb := to_jsonb(new);            -- read by name, so a stub auth.users without these columns still works
  addr text := lower(coalesce(r ->> 'email', ''));
  live jsonb;
begin
  if addr !~ '@(phone|demo)\.ehlaqly\.app$' then return null; end if;
  select to_jsonb(u) into live from auth.users u where u.id = new.id;   -- the row as it is at commit
  if live is null or (live ->> 'email_confirmed_at') is not null then return null; end if;
  raise exception 'phone accounts are made by the app only' using errcode = '42501';
end $$;
revoke all on function auth_block_alias_signup() from public;

drop trigger if exists block_alias_signup on auth.users;
create constraint trigger block_alias_signup after insert on auth.users
  deferrable initially deferred for each row execute function auth_block_alias_signup();
