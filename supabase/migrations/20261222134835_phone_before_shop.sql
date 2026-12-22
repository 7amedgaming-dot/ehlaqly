-- L05-09 (owner, 2026-12-22): a barber needs a linked phone number before opening or joining a shop, checked here
-- and not only by PhoneGate on the screen. Same rule as the screen (barber-startup.ts): signed in by phone, or a phone
-- on the profile. Existing owners and staff are not touched: the check runs only when a shop is created or a worker
-- takes a chair. Production had 110 owners and staff, all with a phone (checked read-only on 2026-12-22).

create or replace function has_linked_phone(p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public, auth as $$
  select coalesce((select p.phone from profiles p where p.id = p_user), '') <> ''
      or exists (select 1 from auth.users u where u.id = p_user
                   and lower(coalesce(to_jsonb(u) ->> 'email', '')) ~ '@(phone|demo)\.ehlaqly\.app$')
$$;
revoke all on function has_linked_phone(uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function has_linked_phone(uuid) from anon, authenticated;
  end if;
end $$;

-- live version: 20261212000102_passwordless_customers.sql; adds the phone checks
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
    if not has_linked_phone(coalesce(auth.uid(), new.owner_id)) then
      raise exception 'اربط رقم موبايلك بحسابك الأول.' using errcode = 'P0001', hint = 'phone_required';
    end if;
    return new;
  end if;
  if tg_table_name = 'chairs' then
    if new.profile_id is not null and new.profile_id is distinct from old.profile_id and (anon or not has_gmail(new.profile_id)) then
      raise exception 'اربط Gmail بحسابك الأول، عليه بيوصلك كود التأكيد.' using errcode = 'P0001', hint = 'gmail_required';
    end if;
    if new.profile_id is not null and new.profile_id is distinct from old.profile_id and not has_linked_phone(new.profile_id) then
      raise exception 'اربط رقم موبايلك بحسابك الأول.' using errcode = 'P0001', hint = 'phone_required';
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

-- A worker joins by an update of chairs.profile_id or, when the owner accepts a request without picking a chair, by an
-- insert (shop_join_decide). Check both. On insert OLD is null, so any profile_id counts as new.
drop trigger if exists chairs_no_anonymous on chairs;
create trigger chairs_no_anonymous before insert or update of profile_id on chairs for each row execute function block_anonymous_staff();
