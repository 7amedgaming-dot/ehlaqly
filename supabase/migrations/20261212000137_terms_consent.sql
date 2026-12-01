-- terms consent (R9.8): an account records which version of the terms and privacy policy it accepted, and when.
-- The sign-up routes (/api/account, /api/email-account) refuse a new account without consent and write it
-- with the server key; quick entry and a first Google account call accept_terms() as the person.

alter table profiles add column if not exists terms_version text;
alter table profiles add column if not exists terms_accepted_at timestamptz;

create or replace function accept_terms(p_version text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  if p_version is null or p_version !~ '^\d{4}-\d{2}$' then
    raise exception 'نسخة الشروط مش مظبوطة.' using errcode = 'P0001';
  end if;
  update profiles set terms_version = p_version, terms_accepted_at = now() where id = u;
  if not found then raise exception 'كمّل بياناتك الأول.' using errcode = 'P0001'; end if;
end $$;

do $$
begin
  revoke all on function accept_terms(text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function accept_terms(text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function accept_terms(text) to authenticated; end if;
end $$;
