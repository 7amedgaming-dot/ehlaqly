-- احلقلي: «حسابي» → link the way in you don't have yet.
--  * A phone account links an e-mail (the recovery e-mail, confirmed by a code). It then signs in with
--    that e-mail and the same password, and gets «نسيت كلمة السر» codes on it.
--  * A Google / Facebook / e-mail account links a phone (profiles.phone, confirmed by a code when
--    codes are on). A confirmed phone signs in with phone + password (phone_owner, earlier migration).
--  * One e-mail and one phone per account, never shared, never merged with another account.

-- one account per linked e-mail (case-insensitive)
create unique index if not exists recovery_emails_email_key on recovery_emails (lower(email));

-- Server only: the account an e-mail signs in to — its own sign-in address first, else a linked
-- (confirmed) recovery e-mail.
create or replace function login_owner(p_email text) returns uuid
language plpgsql stable security definer set search_path = public, auth as $$
declare u uuid;
begin
  select id into u from auth.users where lower(email) = lower(p_email) limit 1;
  if u is not null then return u; end if;
  return (select user_id from recovery_emails where lower(email) = lower(p_email) limit 1);
end $$;

-- The signed-in person's ways in, for «حسابي»: how the account signs in, the linked e-mail (masked)
-- and the phone (with whether it was confirmed).
create or replace function my_sign_in_ways() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  addr text;
  r jsonb;
begin
  if me is null then raise exception 'لازم تسجل دخول الأول.' using errcode = '28000'; end if;
  select lower(coalesce(to_jsonb(u) ->> 'email', '')) into addr from auth.users u where u.id = me;
  -- a Google / Facebook account carries the provider's e-mail too; it has no password of its own
  -- unless an 'email' identity exists
  select jsonb_build_object(
    'login', case when addr like '%@phone.ehlaqly.app' or addr like '%@demo.ehlaqly.app' then 'phone'
                  when exists (select 1 from auth.identities i where i.user_id = me and i.provider = 'email') then 'email'
                  else 'social' end,
    'email', (select regexp_replace(e.email, '^(.)[^@]*', '\1***') from recovery_emails e where e.user_id = me),
    'phone', (select p.phone from profiles p where p.id = me),
    'phone_verified', coalesce((select p.phone_verified from profiles p where p.id = me), false)
  ) into r;
  return r;
end $$;

-- Remove the linked phone. A phone account's number is how it signs in, so it can't be removed.
create or replace function phone_unlink() returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  addr text;
begin
  if me is null then raise exception 'لازم تسجل دخول الأول.' using errcode = '28000'; end if;
  select lower(coalesce(to_jsonb(u) ->> 'email', '')) into addr from auth.users u where u.id = me;
  if addr like '%@phone.ehlaqly.app' or addr like '%@demo.ehlaqly.app' then
    raise exception 'ده الرقم اللي بتدخل بيه، مينفعش تشيله.' using errcode = '42501';
  end if;
  update profiles set phone = null, phone_verified = false where id = me;
end $$;

do $$
begin
  revoke all on function login_owner(text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function login_owner(text) from anon, authenticated;
    grant execute on function login_owner(text) to service_role;
    revoke all on function my_sign_in_ways() from public, anon;
    grant execute on function my_sign_in_ways() to authenticated;
    revoke all on function phone_unlink() from public, anon;
    grant execute on function phone_unlink() to authenticated;
  end if;
end $$;
