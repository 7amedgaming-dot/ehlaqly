-- Issue #356: fail closed for retained deleted/suspended profiles.
-- Does not delete/restore Auth identities, revoke access of active accounts,
-- or expose an API to query other users' account lifecycle.
create schema account_security;
revoke all on schema account_security from public;
grant usage on schema account_security to anon,authenticated,service_role;
create function account_security.current_profile_allowed()
returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select auth.uid() is null or not exists(
   select 1 from public.profiles p where p.id=auth.uid()
     and (p.deleted_at is not null or p.suspended_at is not null)
 )
$$;
revoke all on function account_security.current_profile_allowed() from public;
grant execute on function account_security.current_profile_allowed() to anon,authenticated,service_role;

-- Restrictive predicates are ANDed with existing ownership/member policies.
-- Retain all existing policy names, permissions, and public catalog access.
create policy lifecycle_guard on public.booking_chat_events as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.chairs as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.invoices as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.listing_requests as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.notifications as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.profiles as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.push_tokens as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.recovery_emails as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.reviews as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.shop_pay_settings as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.shop_usage as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.shops as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.subscriptions as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.tickets as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));
create policy lifecycle_guard on public.user_settings as restrictive for all to anon, authenticated
  using ((select account_security.current_profile_allowed()))
  with check ((select account_security.current_profile_allowed()));

CREATE OR REPLACE FUNCTION public.require_live_session()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not session_alive() then
    raise exception 'الجهاز ده اتعمله خروج. سجّل دخول تاني.' using errcode = 'P0001', hint = 'session_ended';
  end if;
  if auth.uid() is not null and exists (select 1 from profiles where id = auth.uid() and deleted_at is not null) then
    raise exception 'الحساب ده اتمسح. سجّل بحساب جديد.' using errcode = 'P0001', hint = 'session_ended';
  end if;
  if auth.uid() is not null and exists (select 1 from profiles where id = auth.uid() and suspended_at is not null) then
    raise exception 'الحساب ده متوقف. كلم خدمة عملاء احلقلي.' using errcode = 'P0001', hint = 'session_ended';
  end if;
end $function$
;

-- Conflict predicate is rechecked under the row lock: a concurrent deletion
-- cannot be followed by an ensure_profile write to the tombstone.
CREATE OR REPLACE FUNCTION public.ensure_profile(p_name text, p_phone text)
 RETURNS profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  where profiles.deleted_at is null and profiles.suspended_at is null
  returning * into p;
  if not found then
    raise exception 'الحساب ده غير متاح. سجّل دخول تاني.' using errcode = 'P0001', hint = 'session_ended';
  end if;
  return p;
end $function$
;
