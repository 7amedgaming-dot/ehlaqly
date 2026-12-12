-- security: phone-domain accounts only from our server (refactor plan PR 6, audit 2026-12-11)
-- 20261210000100 refused a new @phone / @demo.ehlaqly.app user that was still unconfirmed at commit. With Supabase's
-- «confirm e-mail» off (mailer_autoconfirm), a public sign-up is confirmed at once and would pass. Now the user must
-- carry app_metadata.made_by = 'ehlaqly-server', which only the server key can set (the public sign-up can't write
-- app_metadata), whatever mailer_autoconfirm is.
-- ORDER: deploy the app first (it sets the mark from this PR on), then apply this migration; applied before the
-- deploy, phone sign-up is refused until the new code is live.

create or replace function auth_block_alias_signup() returns trigger
language plpgsql security definer set search_path = public, auth as $$
declare
  r jsonb := to_jsonb(new);            -- read by name, so a stub auth.users without these columns still works
  addr text := lower(coalesce(r ->> 'email', ''));
  live jsonb;
begin
  if addr !~ '@(phone|demo)\.ehlaqly\.app$' then return null; end if;
  select to_jsonb(u) into live from auth.users u where u.id = new.id;   -- the row as it is at commit
  if live is null then return null; end if;
  if coalesce(live -> 'raw_app_meta_data' ->> 'made_by', '') = 'ehlaqly-server' then return null; end if;
  raise exception 'phone accounts are made by the app only' using errcode = '42501';
end $$;
revoke all on function auth_block_alias_signup() from public;
