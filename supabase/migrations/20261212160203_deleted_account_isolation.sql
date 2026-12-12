-- Complement the preceding #356 live-session and RLS migration without duplicating policies.
create or replace function public.session_alive() returns boolean
language plpgsql stable security definer set search_path = public as $$
declare sid text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id';
begin
  if auth.uid() is not null and exists (
    select 1 from public.profiles where id = auth.uid() and (deleted_at is not null or suspended_at is not null)
  ) then return false; end if;
  if sid is null or to_regclass('auth.sessions') is null then return true; end if;
  if sid !~ '^[0-9a-fA-F-]{36}$' then return false; end if;
  return exists (select 1 from auth.sessions s where s.id = sid::uuid);
end $$;


CREATE OR REPLACE FUNCTION public.require_live_session()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is not null and exists (select 1 from profiles where id = auth.uid() and deleted_at is not null) then
    raise exception 'الحساب ده اتمسح. سجّل بحساب جديد.' using errcode = 'P0001', hint = 'session_ended';
  end if;
  if auth.uid() is not null and exists (select 1 from profiles where id = auth.uid() and suspended_at is not null) then
    raise exception 'الحساب ده متوقف. كلم خدمة عملاء احلقلي.' using errcode = 'P0001', hint = 'session_ended';
  end if;
  if not session_alive() then
    raise exception 'الجهاز ده اتعمله خروج. سجّل دخول تاني.' using errcode = 'P0001', hint = 'session_ended';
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

