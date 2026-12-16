-- #356: close three authenticated functions that did not call require_live_session().
-- my_has_gmail, my_sign_in_ways and phone_unlink were reachable by a deleted account
-- whose JWT had not yet expired. The first two leak sign-in metadata; phone_unlink
-- could modify the tombstoned profile.

create or replace function my_has_gmail() returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_live_session();
  return has_gmail(auth.uid());
end $$;

create or replace function my_sign_in_ways() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  addr text;
  r jsonb;
begin
  if me is null then raise exception 'لازم تسجل دخول الأول.' using errcode = '28000'; end if;
  perform require_live_session();
  select lower(coalesce(to_jsonb(u) ->> 'email', '')) into addr from auth.users u where u.id = me;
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

create or replace function phone_unlink() returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  addr text;
begin
  if me is null then raise exception 'لازم تسجل دخول الأول.' using errcode = '28000'; end if;
  perform require_live_session();
  select lower(coalesce(to_jsonb(u) ->> 'email', '')) into addr from auth.users u where u.id = me;
  if addr like '%@phone.ehlaqly.app' or addr like '%@demo.ehlaqly.app' then
    raise exception 'ده الرقم اللي بتدخل بيه، مينفعش تشيله.' using errcode = '42501';
  end if;
  update profiles set phone = null, phone_verified = false where id = me;
end $$;
