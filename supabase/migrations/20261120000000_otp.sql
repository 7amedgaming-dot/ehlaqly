-- احلقلي: one-time codes sent on WhatsApp (Meta Cloud API) for sign-up and «نسيت كلمة السر».
--  * Only our server reads or writes these rows (service key); RLS on with no policies.
--  * The code itself is never stored, only a salted hash. 6 digits, valid 10 minutes, 5 tries.
--  * Phones are international (E.164, e.g. +201001234567) so any country works.

create table if not exists otp_codes (
  id uuid primary key default gen_random_uuid(),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  purpose text not null check (purpose in ('signup', 'reset')),
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists otp_codes_phone on otp_codes (phone, purpose, created_at desc);
alter table otp_codes enable row level security;

-- Phones: Egyptian local (01xxxxxxxxx) as before, or international (+<country><number>) for other countries.
create or replace function ensure_profile(p_name text, p_phone text) returns profiles
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); p profiles;
begin
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسمك.' using errcode = 'P0001'; end if;
  if coalesce(p_phone, '') <> '' and p_phone !~ '^01[0125][0-9]{8}$' and p_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'رقم الموبايل مش مظبوط.' using errcode = 'P0001';
  end if;
  insert into profiles (id, full_name, phone) values (u, left(trim(p_name), 60), nullif(p_phone, ''))
  on conflict (id) do update set full_name = excluded.full_name,
    phone = coalesce(excluded.phone, profiles.phone),
    -- a different number than the verified one is unverified again
    phone_verified = profiles.phone_verified and coalesce(excluded.phone, profiles.phone) is not distinct from profiles.phone
  returning * into p;
  return p;
end $$;

-- Old clean-up: codes older than a day are useless.
create or replace function otp_cleanup() returns void language sql security definer set search_path = public as $$
  delete from otp_codes where created_at < now() - interval '1 day'
$$;

-- Server only: find a phone account's user id by its sign-in name (for «نسيت كلمة السر»).
create or replace function auth_user_id_by_email(p_email text) returns uuid
language plpgsql stable security definer set search_path = public, auth as $$
begin
  return (select id from auth.users where lower(email) = lower(p_email) limit 1);
end $$;
revoke all on function auth_user_id_by_email(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function auth_user_id_by_email(text) from anon, authenticated';
    execute 'grant execute on function auth_user_id_by_email(text) to service_role';
  end if;
end $$;
