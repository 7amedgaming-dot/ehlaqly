-- احلقلي: more ways in (e-mail accounts, linking a phone to an account).
--  * The code table also carries codes for e-mail sign-up (no phone yet) and for linking a phone.
--  * Each code row is tied to a phone, an e-mail, or both.
--  * Server-only lookups: the account that owns a phone (sign-in alias, or a verified phone on a profile).

alter table otp_codes alter column phone drop not null;
alter table otp_codes drop constraint if exists otp_codes_target_check;
alter table otp_codes add constraint otp_codes_target_check check (phone is not null or email is not null);
alter table otp_codes drop constraint if exists otp_codes_purpose_check;
alter table otp_codes add constraint otp_codes_purpose_check
  check (purpose in ('signup', 'reset', 'email_verify', 'email_reset', 'email_signup', 'link'));
create index if not exists otp_codes_email on otp_codes (email, purpose, created_at desc) where email is not null;

-- Server only: who owns this phone? p_login = the phone's sign-in alias, p_local = how profiles keep it
-- (Egypt 01…, others +…). The alias account wins; otherwise a profile whose phone was verified.
create or replace function phone_owner(p_login text, p_local text) returns uuid
language plpgsql stable security definer set search_path = public, auth as $$
declare u uuid;
begin
  select id into u from auth.users where lower(email) = lower(p_login) limit 1;
  if u is not null then return u; end if;
  return (select id from profiles where phone = p_local and phone_verified limit 1);
end $$;

-- Server only: the sign-in e-mail of a user (to sign in a linked phone with the account's password).
create or replace function auth_email_of(p_user uuid) returns text
language plpgsql stable security definer set search_path = public, auth as $$
begin
  return (select email from auth.users where id = p_user);
end $$;

-- Server only: a sign-up nobody finished (never confirmed, no profile) — safe to remove so the real
-- owner of that phone or e-mail can make their account.
create or replace function auth_user_unfinished(p_user uuid) returns boolean
language plpgsql stable security definer set search_path = public, auth as $$
begin
  return exists (
    select 1 from auth.users u
    where u.id = p_user and u.email_confirmed_at is null and u.last_sign_in_at is null
      and not exists (select 1 from profiles p where p.id = u.id)
  );
end $$;

do $$
declare f text;
begin
  foreach f in array array['phone_owner(text, text)', 'auth_email_of(uuid)', 'auth_user_unfinished(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon, authenticated', f);
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
