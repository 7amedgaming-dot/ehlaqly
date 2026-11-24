-- احلقلي: no passwords for customers and barbers.
--  * Customers book with name + phone on an anonymous Supabase session (this device only). They can
--    link Google later so their bookings follow them. A typed number never opens another account.
--  * Barbers keep a password (e-mail or phone), but must link a Gmail (where their codes go) before
--    opening a shop or joining one as a worker. An anonymous session can never be a barber.
--  * One number can't hold active bookings from two devices at once (stops one person filling a
--    queue with throw-away sessions).

-- true for Supabase's anonymous sign-in (the JWT says so; the user row too, when it has the column)
create or replace function is_anonymous() returns boolean
language plpgsql stable security definer set search_path = public, auth as $$
declare c text := nullif(current_setting('request.jwt.claims', true), '');
begin
  if c is not null and (c::jsonb ->> 'is_anonymous') = 'true' then return true; end if;
  return coalesce((select (to_jsonb(u) ->> 'is_anonymous')::boolean from auth.users u where u.id = auth.uid()), false);
end $$;

-- A barber's account has a proven Gmail, where its codes go: Google linked, or an e-mail confirmed
-- with a code (an e-mail sign-in, or the e-mail linked in «حسابي»).
create or replace function has_gmail(p_user uuid default auth.uid()) returns boolean
language plpgsql stable security definer set search_path = public, auth as $$
declare addr text;
begin
  if exists (select 1 from auth.identities i where i.user_id = p_user and i.provider = 'google') then return true; end if;
  if exists (select 1 from recovery_emails e where e.user_id = p_user) then return true; end if;
  select lower(coalesce(to_jsonb(u) ->> 'email', '')) into addr from auth.users u
    where u.id = p_user and (to_jsonb(u) ->> 'email_confirmed_at') is not null;
  return coalesce(addr, '') <> '' and addr !~ '@(phone|demo)\.ehlaqly\.app$'
     and exists (select 1 from auth.identities i where i.user_id = p_user and i.provider = 'email');
end $$;

-- barbers and owners: never an anonymous session, and a linked Gmail before opening or joining a shop
create or replace function block_anonymous_staff() returns trigger
language plpgsql security definer set search_path = public as $$
declare anon boolean := is_anonymous();
begin
  if is_admin() then return new; end if;
  -- each table on its own branch: plpgsql may read every field named in one condition
  if tg_table_name = 'shops' then
    if anon or not has_gmail() then
      raise exception 'اربط Gmail بحسابك الأول، عليه بيوصلك كود التأكيد.' using errcode = 'P0001', hint = 'gmail_required';
    end if;
    return new;
  end if;
  if tg_table_name = 'chairs' then
    if new.profile_id is not null and new.profile_id is distinct from old.profile_id and (anon or not has_gmail(new.profile_id)) then
      raise exception 'اربط Gmail بحسابك الأول، عليه بيوصلك كود التأكيد.' using errcode = 'P0001', hint = 'gmail_required';
    end if;
    return new;
  end if;
  if tg_table_name = 'profiles' then
    if anon and new.role <> 'customer' and new.role is distinct from old.role then
      raise exception 'الحلاق لازم يعمل حساب.' using errcode = 'P0001', hint = 'gmail_required';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists shops_no_anonymous on shops;
create trigger shops_no_anonymous before insert on shops for each row execute function block_anonymous_staff();
drop trigger if exists chairs_no_anonymous on chairs;
create trigger chairs_no_anonymous before update of profile_id on chairs for each row execute function block_anonymous_staff();
drop trigger if exists profiles_no_anonymous_staff on profiles;
create trigger profiles_no_anonymous_staff before update of role on profiles for each row execute function block_anonymous_staff();

-- one number, one active booking set: another device with the same number waits until it ends
create or replace function one_active_per_phone() returns trigger
language plpgsql security definer set search_path = public as $$
declare ph text;
begin
  if new.customer_id is null or new.status not in ('requested', 'booked', 'queued') then return new; end if;
  select phone into ph from profiles where id = new.customer_id;
  if coalesce(ph, '') = '' then return new; end if;
  if exists (
    select 1 from tickets t join profiles p on p.id = t.customer_id
    where p.phone = ph and t.customer_id <> new.customer_id
      and t.status in ('requested', 'booked', 'queued', 'called', 'serving')
  ) then
    raise exception 'الرقم ده عليه حجز شغال من جهاز تاني.' using errcode = 'P0001', hint = 'booking_active';
  end if;
  return new;
end $$;

drop trigger if exists tickets_one_active_per_phone on tickets;
create trigger tickets_one_active_per_phone before insert on tickets for each row execute function one_active_per_phone();

revoke all on function is_anonymous() from public;
revoke all on function has_gmail(uuid) from public;

-- the barber screen asks before «افتح محلك» (only about the signed-in person)
create or replace function my_has_gmail() returns boolean
language sql stable security definer set search_path = public as $$ select has_gmail(auth.uid()) $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant execute on function is_anonymous() to authenticated;
    revoke all on function my_has_gmail() from public, anon;
    grant execute on function my_has_gmail() to authenticated;
  end if;
end $$;
