-- Decision 73 (2.0 plan): signing a device out ends it on the server at once.
--
-- sign_out_session (migration 145) and «خروج» delete the device's row in auth.sessions, so the device
-- can't refresh. Its access token (a JWT) was still accepted until it expired (up to 1 hour), because
-- PostgREST checks the signature only. Now every permission helper also checks that the token's
-- session_id still has its row in auth.sessions: a signed-out device is refused by every function
-- that needs a signed-in person, with hint 'session_ended', and the app signs it out locally.
-- A token without a session_id (the service role, server routes, tests) is not affected.

/** Is the caller's sign-in still open? True when the token carries no session_id. */
create or replace function session_alive() returns boolean
language plpgsql stable security definer set search_path = public as $$
declare sid text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id';
begin
  if sid is null or to_regclass('auth.sessions') is null then return true; end if;
  if sid !~ '^[0-9a-fA-F-]{36}$' then return false; end if;
  return exists (select 1 from auth.sessions s where s.id = sid::uuid);
end $$;

/** Refuses a token whose device was signed out. */
create or replace function require_live_session() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not session_alive() then
    raise exception 'الجهاز ده اتعمله خروج. سجّل دخول تاني.' using errcode = 'P0001', hint = 'session_ended';
  end if;
end $$;

create or replace function require_user() returns uuid language plpgsql stable as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'لازم تسجل دخول الأول.' using errcode = 'P0001'; end if;
  perform require_live_session();
  return u;
end $$;

create or replace function require_staff(p_shop uuid) returns void language plpgsql stable security definer set search_path = public as $$
begin
  perform require_live_session();
  if not (is_shop_staff(p_shop) or is_admin()) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
end $$;

create or replace function require_owner(p_shop uuid) returns void language plpgsql stable security definer set search_path = public as $$
begin
  perform require_live_session();
  if not is_shop_owner(p_shop) then raise exception 'صاحب المحل بس اللي يقدر يعمل ده.' using errcode = 'P0001'; end if;
end $$;

-- require_user runs as its caller (not security definer), so a signed-in person needs these two; they
-- only tell the caller about their own sign-in.
do $$ begin
  revoke all on function session_alive() from public, anon;
  revoke all on function require_live_session() from public, anon;
  grant execute on function session_alive() to authenticated;
  grant execute on function require_live_session() to authenticated;
end $$;
