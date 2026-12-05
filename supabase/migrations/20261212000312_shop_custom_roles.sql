-- R26.1 (phase 08): a custom shop role. The owner names a role and picks its permissions from a fixed list; a team
-- member (chair) can then hold it instead of barber / manager / cashier / accountant.
--
--   * shop_custom_roles: one row per named role, per shop. Its permissions are a subset of shop_custom_permissions():
--     the owner-only rights (crm_merge, shift_reopen, team, settings) are never given to a custom role.
--   * chairs.role = 'custom' with chairs.custom_role_id; the pair (shop_id, custom_role_id) is a foreign key, so a
--     chair can only hold a role of its own shop. Any other role clears custom_role_id (trigger), so older code that
--     sets role = 'barber' (admin_delete_account) keeps working.
--   * shop_role(shop) gives 'custom:<id>' for such a member (the same shape as platform_role in migration 262);
--     shop_role_perms reads that role's list. shop_can / require_shop_perm / shop_my_access work through them, so
--     every existing server check applies to custom roles unchanged.
--   * Checks written as shop_role(...) in ('owner', 'admin', 'manager') (free prices at the till, edits and returns
--     of invoices) stay closed to a custom role: those are the manager's and the owner's.
--   * Every change is in the shop's audit log (trigger audit_row on shop_custom_roles, and chairs.custom_role_id).
-- RPCs (owner only): shop_custom_role_save, shop_custom_role_delete; shop_team_set takes p_custom_role;
-- shop_team lists the roles and each member's custom role.

/** The permissions a custom shop role may hold (the owner-only ones are left out). */
create or replace function shop_custom_permissions() returns text[]
language sql immutable as $$
  select array['queue', 'pos', 'crm', 'shift', 'reports', 'money', 'audit', 'search']::text[]
$$;

create table if not exists shop_custom_roles (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  name text not null check (length(name) between 2 and 30),
  perms text[] not null check (cardinality(perms) > 0 and array_position(perms, null) is null and perms <@ shop_custom_permissions()),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, name),
  unique (shop_id, id)
);
alter table shop_custom_roles enable row level security;   -- no policies: read through shop_team only
revoke all on shop_custom_roles from public, anon, authenticated;

drop trigger if exists shop_custom_roles_audit on shop_custom_roles;
create trigger shop_custom_roles_audit after insert or update or delete on shop_custom_roles
  for each row execute function audit_row();

-- ============================================================ chairs hold a custom role
alter table chairs add column if not exists custom_role_id uuid;
alter table chairs drop constraint if exists chairs_custom_role_fk;
alter table chairs add constraint chairs_custom_role_fk foreign key (shop_id, custom_role_id)
  references shop_custom_roles (shop_id, id);
create index if not exists chairs_custom_role on chairs (custom_role_id) where custom_role_id is not null;

/** Internal: a role other than «custom» carries no custom role; a chair moved to another shop drops its custom role. */
create or replace function chairs_custom_role_clear() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.shop_id is distinct from old.shop_id and new.role = 'custom' then
    new.role := 'barber';
  end if;
  if new.role <> 'custom' then new.custom_role_id := null; end if;
  return new;
end $$;
drop trigger if exists chairs_custom_role_clear on chairs;
create trigger chairs_custom_role_clear before insert or update of role, custom_role_id, shop_id on chairs
  for each row execute function chairs_custom_role_clear();

alter table chairs drop constraint if exists chairs_role_check;
alter table chairs add constraint chairs_role_check check (
  (role in ('barber', 'manager', 'cashier', 'accountant') and custom_role_id is null)
  or (role = 'custom' and custom_role_id is not null));

-- the audit trigger now also sees a change from one custom role to another
drop trigger if exists chairs_audit on chairs;
create trigger chairs_audit after insert or delete or update of role, custom_role_id, commission_pct, profile_id, barber_name on chairs
  for each row execute function audit_row();

-- ============================================================ role and permissions
-- live version from 20261212000140_shop_roles_audit_log.sql; adds 'custom:<id>'
/** Internal: the caller's role in a shop, or null. A deleted shop gives no role. */
create or replace function shop_role(p_shop uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from shops where id = p_shop and owner_id = auth.uid() and deleted_at is null) then 'owner'
    else coalesce(
      (select case when c.role = 'custom' then 'custom:' || c.custom_role_id::text else c.role end
        from chairs c join shops s on s.id = c.shop_id
        where c.shop_id = p_shop and c.profile_id = auth.uid() and s.deleted_at is null
        order by case c.role when 'manager' then 1 when 'custom' then 2 when 'accountant' then 3 when 'cashier' then 4 else 5 end limit 1),
      case when is_admin() then 'admin' end)
  end
$$;

-- live version from 20261212000140_shop_roles_audit_log.sql; reads a custom role's list (no longer immutable)
/** What each role may do. Owner-only: crm_merge, shift_reopen, team, settings. */
create or replace function shop_role_perms(p_role text) returns text[]
language sql stable security definer set search_path = public as $$
  select case
    when p_role in ('owner', 'admin') then
      array['queue', 'pos', 'crm', 'crm_merge', 'shift', 'shift_reopen', 'reports', 'money', 'audit', 'team', 'settings', 'search']
    when p_role = 'manager' then array['queue', 'pos', 'crm', 'shift', 'reports', 'audit', 'search']
    when p_role = 'cashier' then array['queue', 'pos', 'crm', 'shift', 'search']
    when p_role = 'accountant' then array['shift', 'reports', 'money', 'audit', 'search']
    when p_role = 'barber' then array['queue', 'pos', 'search']
    when p_role like 'custom:%' then
      coalesce((select r.perms from shop_custom_roles r where 'custom:' || r.id::text = p_role), '{}'::text[])
    else '{}'::text[]
  end
$$;

-- live version from 20261212000140_shop_roles_audit_log.sql; adds the custom role's name
/** Staff: my role here and what it opens (the desk hides the rest; the server checks again on every call). */
create or replace function shop_my_access(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r text;
begin
  perform require_staff(p_shop);
  r := shop_role(p_shop);
  return jsonb_build_object('role', r, 'perms', to_jsonb(shop_role_perms(r)),
    'role_name', (select name from shop_custom_roles where 'custom:' || id::text = r),
    'chair_id', (select id from chairs where shop_id = p_shop and profile_id = auth.uid() order by position limit 1));
end $$;

-- ============================================================ the owner manages custom roles
/** Owner: create (p_id null) or change a custom role. Returns its id. */
create or replace function shop_custom_role_save(p_shop uuid, p_id uuid, p_name text, p_perms text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, '')); v_perms text[]; v_id uuid;
begin
  perform require_owner(p_shop);
  if length(v_name) not between 2 and 30 then raise exception 'اسم الدور من 2 لـ 30 حرف.' using errcode = 'P0001'; end if;
  if coalesce(cardinality(p_perms), 0) = 0 or array_position(p_perms, null) is not null
     or not (p_perms <@ shop_custom_permissions()) then
    raise exception 'اختار صلاحية واحدة على الأقل من القائمة.' using errcode = 'P0001';
  end if;
  if exists (select 1 from shop_custom_roles where shop_id = p_shop and lower(name) = lower(v_name) and id is distinct from p_id) then
    raise exception 'فيه دور بنفس الاسم.' using errcode = 'P0001';
  end if;
  select array_agg(distinct x order by x) into v_perms from unnest(p_perms) x;
  if p_id is null then
    if (select count(*) from shop_custom_roles where shop_id = p_shop) >= 20 then
      raise exception 'أقصى عدد 20 دور مخصص.' using errcode = 'P0001';
    end if;
    insert into shop_custom_roles (shop_id, name, perms) values (p_shop, v_name, v_perms) returning id into v_id;
  else
    update shop_custom_roles set name = v_name, perms = v_perms, updated_at = now()
    where id = p_id and shop_id = p_shop returning id into v_id;
    if v_id is null then raise exception 'الدور ده مش موجود.' using errcode = 'P0001'; end if;
  end if;
  return v_id;
end $$;

/** Owner: delete a custom role nobody holds. */
create or replace function shop_custom_role_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r shop_custom_roles;
begin
  select * into r from shop_custom_roles where id = p_id;
  if r.id is null then raise exception 'الدور ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(r.shop_id);
  if exists (select 1 from chairs where custom_role_id = p_id) then
    raise exception 'فيه حد من الفريق واخد الدور ده. غيّر دوره الأول.' using errcode = 'P0001';
  end if;
  delete from shop_custom_roles where id = p_id;
end $$;

-- live version from 20261212000140_shop_roles_audit_log.sql; takes the custom role (a new argument, so drop the old one)
drop function if exists shop_team_set(uuid, text, int);
create or replace function shop_team_set(p_chair uuid, p_role text, p_commission int, p_custom_role uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  if p_role not in ('barber', 'manager', 'cashier', 'accountant', 'custom') then raise exception 'الدور مش مظبوط.' using errcode = 'P0001'; end if;
  if p_role = 'custom' and not exists (select 1 from shop_custom_roles where id = p_custom_role and shop_id = c.shop_id) then
    raise exception 'الدور مش مظبوط.' using errcode = 'P0001';
  end if;
  if p_commission is null or p_commission not between 0 and 100 then raise exception 'النسبة من 0 لـ 100.' using errcode = 'P0001'; end if;
  update chairs set role = p_role, custom_role_id = case when p_role = 'custom' then p_custom_role end, commission_pct = p_commission
  where id = p_chair;
end $$;

-- live version from 20261126000000_shop_growth.sql; adds each member's custom role and the shop's custom roles
create or replace function shop_team(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return jsonb_build_object(
    'invite_code', (select invite_code from shops where id = p_shop),
    'members', coalesce((select jsonb_agg(jsonb_build_object(
        'chair_id', c.id, 'barber', c.barber_name, 'role', c.role, 'custom_role_id', c.custom_role_id,
        'commission_pct', c.commission_pct, 'status', c.status,
        'linked', c.profile_id is not null, 'phone', p.phone,
        'in_since', (select a.in_at from attendance a where a.shop_id = p_shop and a.profile_id = c.profile_id and a.out_at is null),
        'today_min', coalesce((select round(sum(extract(epoch from coalesce(a.out_at, now()) - a.in_at)) / 60)::int from attendance a
                               where a.shop_id = p_shop and a.profile_id = c.profile_id
                                 and (a.in_at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date), 0))
        order by c.position) from chairs c left join profiles p on p.id = c.profile_id where c.shop_id = p_shop), '[]'::jsonb),
    'custom_roles', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'perms', r.perms,
        'members', (select count(*) from chairs c where c.custom_role_id = r.id)) order by r.name)
      from shop_custom_roles r where r.shop_id = p_shop), '[]'::jsonb));
end $$;

do $$ begin
  revoke all on function shop_role_perms(text) from public, anon, authenticated;
  revoke all on function chairs_custom_role_clear() from public, anon, authenticated;
  revoke all on function shop_custom_role_save(uuid, uuid, text, text[]), shop_custom_role_delete(uuid),
    shop_team_set(uuid, text, int, uuid) from public, anon;
  grant execute on function shop_custom_role_save(uuid, uuid, text, text[]), shop_custom_role_delete(uuid),
    shop_team_set(uuid, text, int, uuid) to authenticated;
end $$;
