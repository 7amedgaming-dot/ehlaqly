-- R26.2: named roles with explicit platform permissions and no role-management delegation.
create function platform_custom_permissions() returns text[]
language sql immutable set search_path = public as $$
  select array['stats', 'shops.read', 'accounts.read', 'moderation', 'payments', 'books', 'coupons',
    'listings', 'plans.read', 'audit.read', 'support.tickets', 'bookings.read']::text[]
$$;

create table platform_custom_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(name) between 2 and 48),
  perms text[] not null check (cardinality(perms) > 0 and array_position(perms, null) is null and perms <@ platform_custom_permissions()),
  updated_at timestamptz not null default now()
);
alter table platform_custom_roles enable row level security;
revoke all on platform_custom_roles from public, anon, authenticated;
create trigger platform_audit after insert or update on platform_custom_roles for each row
execute function platform_audit_row('always', 'id');

alter table platform_roles drop constraint platform_roles_role_check;
alter table platform_roles add column custom_role_id uuid references platform_custom_roles(id);
alter table platform_roles add constraint platform_roles_role_check check (
  (role in ('super_admin','admin','support','accountant','marketing') and custom_role_id is null)
  or (role = 'custom' and custom_role_id is not null)
);

create or replace function platform_role(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when r.role = 'custom' then 'custom:' || r.custom_role_id::text else coalesce(r.role, 'super_admin') end
  from profiles p left join platform_roles r on r.user_id = p.id
  where p.id = p_user and p.role = 'admin' and p.deleted_at is null
$$;

create function admin_custom_roles() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('platform') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'perms', perms) order by name), '[]'::jsonb)
          from platform_custom_roles);
end $$;

create function admin_save_custom_role(p_id uuid, p_name text, p_perms text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, '')); v_perms text[]; v_id uuid;
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if length(v_name) not between 2 and 48 or coalesce(cardinality(p_perms), 0) = 0
     or array_position(p_perms, null) is not null or not (p_perms <@ platform_custom_permissions()) then
    raise exception 'اكتب اسم الدور واختار صلاحيات من القائمة.' using errcode = 'P0001';
  end if;
  select array_agg(distinct permission order by permission) into v_perms from unnest(p_perms) permission;
  if p_id is null then
    insert into platform_custom_roles (name, perms) values (v_name, v_perms) returning id into v_id;
  else
    update platform_custom_roles set name = v_name, perms = v_perms, updated_at = now()
    where id = p_id returning id into v_id;
    if not found then raise exception 'الدور ده مش موجود.' using errcode = 'P0001'; end if;
  end if;
  return v_id;
end $$;

revoke all on function admin_custom_roles(), admin_save_custom_role(uuid,text,text[]) from public, anon;
grant execute on function admin_custom_roles(), admin_save_custom_role(uuid,text,text[]) to authenticated;

create or replace function platform_role_perms(p_role text) returns text[]
language sql stable security definer set search_path = public as $$
  select case p_role
    when 'super_admin' then array['stats', 'shops.read', 'shops.edit', 'accounts.read', 'accounts.delete', 'moderation', 'payments',
                                  'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read', 'platform', 'support.tickets', 'bookings.read']
    when 'admin'       then array['stats', 'shops.read', 'shops.edit', 'accounts.read', 'accounts.delete', 'moderation', 'payments',
                                  'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read', 'support.tickets', 'bookings.read']
    when 'support'     then array['stats', 'shops.read', 'accounts.read', 'moderation', 'support.tickets', 'bookings.read']
    when 'accountant'  then array['stats', 'shops.read', 'payments', 'books', 'plans.read']
    when 'marketing'   then array['stats', 'shops.read', 'coupons', 'listings', 'plans.read']
    else coalesce((select r.perms from platform_custom_roles r where 'custom:' || r.id::text = p_role), '{}'::text[]) end
$$;

create or replace function platform_me() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when platform_role(auth.uid()) is null then null else jsonb_build_object(
    'role', platform_role(auth.uid()),
    'role_label', (select c.name from platform_roles r join platform_custom_roles c on c.id=r.custom_role_id where r.user_id=auth.uid()), 'perms', to_jsonb(platform_role_perms(platform_role(auth.uid()))),
    'aal', coalesce(jwt_claims() ->> 'aal', 'aal1'), 'mfa_enrolled', mfa_enrolled(auth.uid()),
    'mfa_required', admin_mfa_required(), 'aal_ok', platform_aal_ok(), 'recent_mfa', platform_recent_mfa()) end
$$;

create or replace function admin_staff_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('platform') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('user_id', p.id, 'name', p.full_name, 'phone', p.phone,
            'role', platform_role(p.id), 'role_label', c.name, 'granted_at', r.granted_at, 'mfa', mfa_enrolled(p.id)) order by r.granted_at nulls first), '[]'::jsonb)
          from profiles p left join platform_roles r on r.user_id = p.id
          left join platform_custom_roles c on c.id = r.custom_role_id
          where p.role = 'admin' and p.deleted_at is null);
end $$;

create or replace function admin_set_role(p_phone text, p_role text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t profiles; old text; custom_id uuid;
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ehlaqly:platform-role-grants', 0));
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_role is not null and p_role not in ('super_admin', 'admin', 'support', 'accountant', 'marketing') then
    select id into custom_id from platform_custom_roles where 'custom:' || id::text = p_role;
    if custom_id is null then raise exception 'الدور ده مش موجود.' using errcode = 'P0001', hint = 'bad_role'; end if;
  end if;
  select * into t from profiles
   where deleted_at is null and phone_verified and booking_phone_key(phone) = booking_phone_key(p_phone)
   order by created_at limit 1;
  if t.id is null then raise exception 'مفيش حساب متأكد برقم الموبايل ده.' using errcode = 'P0001', hint = 'account_not_found'; end if;
  if t.id = me then raise exception 'مينفعش تغيّر دورك بنفسك.' using errcode = 'P0001', hint = 'own_account'; end if;
  if t.role = 'barber' or exists (select 1 from shops where owner_id = t.id and deleted_at is null)
     or exists (select 1 from chairs where profile_id = t.id) then
    raise exception 'ده حساب حلاق. اعمل حساب منفصل للإدارة.' using errcode = 'P0001', hint = 'staff_is_barber';
  end if;
  old := platform_role(t.id);
  if old = 'super_admin' and p_role is distinct from 'super_admin'
     and (select count(*) from profiles p where p.role = 'admin' and p.deleted_at is null and platform_role(p.id) = 'super_admin') <= 1 then
    raise exception 'لازم يفضل مدير عام واحد على الأقل.' using errcode = 'P0001', hint = 'last_super_admin';
  end if;
  if p_role is null then
    delete from platform_roles where user_id = t.id;
    update profiles set role = 'customer' where id = t.id and role = 'admin';
  else
    insert into platform_roles (user_id, role, custom_role_id, granted_by)
    values (t.id, case when custom_id is null then p_role else 'custom' end, custom_id, me)
    on conflict (user_id) do update set role = excluded.role, custom_role_id = excluded.custom_role_id, granted_by = me, granted_at = now();
    update profiles set role = 'admin' where id = t.id;
  end if;
  return jsonb_build_object('user_id', t.id, 'name', t.full_name, 'role', p_role);
end $$;
