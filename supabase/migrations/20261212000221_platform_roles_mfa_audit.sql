-- platform roles, admin 2FA and a protected audit log (phase 15: R26.2, R26.3, R26.4; S-06)
--
-- Roles: super_admin, admin, support, accountant, marketing (table platform_roles). What each may do is in
--   platform_role_perms() and docs/PERMISSIONS_MATRIX.md. An account with profiles.role = 'admin' and no row
--   here (made admin by hand in the database, like the owner's account today) counts as super_admin, so the
--   current admin sign-in keeps working. Every current admin also gets a super_admin row below.
-- 2FA: Supabase MFA (TOTP). A platform account needs a session at aal2 when it has a verified factor, or when
--   the switch app_settings.admin_mfa_required is on (only a super admin at aal2 can turn it on). Until the
--   owner adds a factor and turns the switch on, a password session still works. Sensitive actions (roles,
--   prices and limits, payment numbers, deleting accounts, the switch itself) also need the code entered in
--   the last 15 minutes, once the account has a factor.
-- Audit log: platform_audit_log, written by triggers. Every change to roles, plans, settings and coupons is
--   kept; changes to shops, accounts, invoices, subscriptions, reviews, listings and platform expenses are
--   kept when a platform account made them. Rows can never be changed or deleted (trigger), and the browser
--   roles cannot touch the table; super admins and admins read it through admin_audit_log().

-- Roles ------------------------------------------------------------------------------------------------
create table if not exists platform_roles (
  user_id uuid primary key references profiles (id) on delete cascade,
  role text not null check (role in ('super_admin', 'admin', 'support', 'accountant', 'marketing')),
  granted_by uuid references profiles (id) on delete set null,
  granted_at timestamptz not null default now()
);
alter table platform_roles enable row level security;
revoke all on table platform_roles from public, anon, authenticated;

insert into platform_roles (user_id, role)
select id, 'super_admin' from profiles where role = 'admin' and deleted_at is null
on conflict (user_id) do nothing;

/** The caller's platform role, or null. Needs profiles.role = 'admin' too (one switch turns a staff account off). */
create or replace function platform_role(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(r.role, 'super_admin')
  from profiles p left join platform_roles r on r.user_id = p.id
  where p.id = p_user and p.role = 'admin' and p.deleted_at is null
$$;

/** What each role may do. One list for the database and the admin screen. */
create or replace function platform_role_perms(p_role text) returns text[]
language sql immutable set search_path = public as $$
  select case p_role
    when 'super_admin' then array['stats', 'shops.read', 'shops.edit', 'accounts.read', 'accounts.delete', 'moderation', 'payments',
                                  'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read', 'platform']
    when 'admin'       then array['stats', 'shops.read', 'shops.edit', 'accounts.read', 'accounts.delete', 'moderation', 'payments',
                                  'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read']
    when 'support'     then array['stats', 'shops.read', 'accounts.read', 'moderation']
    when 'accountant'  then array['stats', 'shops.read', 'payments', 'books', 'plans.read']
    when 'marketing'   then array['stats', 'shops.read', 'coupons', 'listings', 'plans.read']
    else '{}'::text[] end
$$;

-- 2FA --------------------------------------------------------------------------------------------------
/** The caller's JWT claims (PostgREST sets request.jwt.claims); empty outside a request. */
create or replace function jwt_claims() returns jsonb
language sql stable set search_path = public as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;

/** True when the person has a verified 2FA factor (Supabase auth.mfa_factors). */
create or replace function mfa_enrolled(p_user uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r boolean;
begin
  if p_user is null or to_regclass('auth.mfa_factors') is null then return false; end if;
  execute 'select exists (select 1 from auth.mfa_factors where user_id = $1 and status::text = ''verified'')' into r using p_user;
  return r;
end $$;

create or replace function admin_mfa_required() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value = 'true'::jsonb from app_settings where key = 'admin_mfa_required'), false)
$$;

/** The session is strong enough for platform work: aal2, or no factor yet while the switch is off. */
create or replace function platform_aal_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(jwt_claims() ->> 'aal', '') = 'aal2' or (not mfa_enrolled(auth.uid()) and not admin_mfa_required())
$$;

/** For sensitive actions: the 2FA code was entered in the last p_minutes (amr timestamp in the JWT). */
create or replace function platform_recent_mfa(p_minutes int default 15) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when coalesce(jwt_claims() ->> 'aal', '') = 'aal2' then exists (
      select 1 from jsonb_array_elements(coalesce(jwt_claims() -> 'amr', '[]'::jsonb)) a
      where a ->> 'method' in ('totp', 'phone', 'webauthn')
        and (a ->> 'timestamp')::bigint >= extract(epoch from now())::bigint - p_minutes * 60)
    else platform_aal_ok() end
$$;

/**
 * The permission check of every admin function. False when the role lacks p_perm. Raises (with a code the
 * screen branches on) when the role has it but the session needs 2FA first, or a fresh code for p_sensitive.
 */
create or replace function platform_can(p_perm text, p_sensitive boolean default false) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r text := platform_role(auth.uid());
begin
  if r is null or not (p_perm = any (platform_role_perms(r))) then return false; end if;
  if not platform_aal_ok() then
    raise exception 'لازم تدخل كود التحقق بخطوتين الأول.' using errcode = 'P0001', hint = 'mfa_required';
  end if;
  if p_sensitive and not platform_recent_mfa() then
    raise exception 'الإجراء ده محتاج كود التحقق تاني. ادخله من تبويب «الأمان».' using errcode = 'P0001', hint = 'mfa_recent';
  end if;
  return true;
end $$;

-- live version: 20261115000000_init.sql. Full admin = super_admin or admin, with a strong enough session.
-- Used by RLS policies and require_staff, so it never raises.
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(platform_role(auth.uid()) in ('super_admin', 'admin'), false) and platform_aal_ok()
$$;

-- live version: 20261116000200_admin_listings.sql. is_admin here means «a platform account» (which screen to
-- open); what it may do is in platform.
create or replace function whoami() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', auth.uid(), 'role', (select role from profiles where id = auth.uid()),
                            'is_admin', platform_role(auth.uid()) is not null)
$$;

/** The admin screen: my role, what I may do, and the 2FA state of this session. */
create or replace function platform_me() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when platform_role(auth.uid()) is null then null else jsonb_build_object(
    'role', platform_role(auth.uid()), 'perms', to_jsonb(platform_role_perms(platform_role(auth.uid()))),
    'aal', coalesce(jwt_claims() ->> 'aal', 'aal1'), 'mfa_enrolled', mfa_enrolled(auth.uid()),
    'mfa_required', admin_mfa_required(), 'aal_ok', platform_aal_ok(), 'recent_mfa', platform_recent_mfa()) end
$$;

/** Turn «2FA required for every platform account» on or off. On needs this session at aal2. */
create or replace function admin_mfa_require(p_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_on and coalesce(jwt_claims() ->> 'aal', '') <> 'aal2' then
    raise exception 'فعّل التحقق بخطوتين لحسابك وادخل الكود الأول، عشان ما تتقفلش برّه.' using errcode = 'P0001', hint = 'mfa_required';
  end if;
  insert into app_settings (key, value, updated_at, updated_by) values ('admin_mfa_required', to_jsonb(coalesce(p_on, false)), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  return coalesce(p_on, false);
end $$;

-- Staff management (super admin) ----------------------------------------------------------------------
create or replace function admin_staff_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('platform') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('user_id', p.id, 'name', p.full_name, 'phone', p.phone,
            'role', platform_role(p.id), 'granted_at', r.granted_at, 'mfa', mfa_enrolled(p.id)) order by r.granted_at nulls first), '[]'::jsonb)
          from profiles p left join platform_roles r on r.user_id = p.id
          where p.role = 'admin' and p.deleted_at is null);
end $$;

/**
 * Give a platform role to an account (by its verified phone), change it, or take it away (p_role null).
 * Never your own account, never the last super admin, never a barber's account (keep staff accounts separate).
 */
create or replace function admin_set_role(p_phone text, p_role text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t profiles; old text;
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_role is not null and p_role not in ('super_admin', 'admin', 'support', 'accountant', 'marketing') then
    raise exception 'الدور ده مش موجود.' using errcode = 'P0001', hint = 'bad_role';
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
    insert into platform_roles (user_id, role, granted_by) values (t.id, p_role, me)
    on conflict (user_id) do update set role = excluded.role, granted_by = me, granted_at = now();
    update profiles set role = 'admin' where id = t.id;
  end if;
  return jsonb_build_object('user_id', t.id, 'name', t.full_name, 'role', p_role);
end $$;

-- Audit log --------------------------------------------------------------------------------------------
create table if not exists platform_audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,                 -- auth.uid() of who did it; null for the system (cron, server key)
  actor_role text,            -- their platform role at that moment
  aal text,                   -- the session's 2FA level
  action text not null,       -- insert / update / delete
  target_table text not null,
  target_id text,
  before jsonb,
  after jsonb
);
create index if not exists platform_audit_log_at on platform_audit_log (at desc);
create index if not exists platform_audit_log_target on platform_audit_log (target_table, target_id);
alter table platform_audit_log enable row level security;
revoke all on table platform_audit_log from public, anon, authenticated;

create or replace function platform_audit_protect() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'سجل المراجعة مينفعش يتعدل ولا يتمسح.' using errcode = 'P0001', hint = 'audit_locked';
end $$;
drop trigger if exists platform_audit_no_change on platform_audit_log;
create trigger platform_audit_no_change before update or delete on platform_audit_log
  for each row execute function platform_audit_protect();
drop trigger if exists platform_audit_no_truncate on platform_audit_log;
create trigger platform_audit_no_truncate before truncate on platform_audit_log
  for each statement execute function platform_audit_protect();

/** Row trigger. Argument 'always': log every change; otherwise only changes made by a platform account. */
create or replace function platform_audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := platform_role(auth.uid()); o jsonb; n jsonb;
begin
  if coalesce(tg_argv[0], '') <> 'always' and r is null then return null; end if;
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and o = n then return null; end if;
  insert into platform_audit_log (actor, actor_role, aal, action, target_table, target_id, before, after)
  values (auth.uid(), r, jwt_claims() ->> 'aal', lower(tg_op), tg_table_name,
          coalesce(n, o) ->> coalesce(tg_argv[1], 'id'), o, n);
  return null;
end $$;

do $$
declare t record;
begin
  for t in select * from (values
    ('platform_roles', 'always', 'user_id'), ('plans', 'always', 'key'), ('app_settings', 'always', 'key'),
    ('coupons', 'always', 'code'), ('fx_rates', 'always', 'id'),
    ('shops', 'staff', 'id'), ('profiles', 'staff', 'id'), ('invoices', 'staff', 'id'), ('subscriptions', 'staff', 'shop_id'),
    ('reviews', 'staff', 'ticket_id'), ('listings', 'staff', 'id'), ('platform_expenses', 'staff', 'id'),
    ('safety_reports', 'staff', 'id'), ('safety_hidden', 'staff', 'id'), ('subscription_transfer_receipts', 'staff', 'id')
  ) v(tbl, mode, pk) loop
    if to_regclass('public.' || t.tbl) is not null then
      execute format('drop trigger if exists platform_audit on %I', t.tbl);
      execute format('create trigger platform_audit after insert or update or delete on %I for each row execute function platform_audit_row(%L, %L)',
                     t.tbl, t.mode, t.pk);
    end if;
  end loop;
end $$;

/** The audit log for super admins and admins, newest first; p_before pages back, p_table filters. */
create or replace function admin_audit_log(p_limit int default 100, p_before bigint default null, p_table text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('audit.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(x order by x.id desc), '[]'::jsonb) from (
    select l.id, l.at, l.actor, coalesce(p.full_name, '') as actor_name, l.actor_role, l.aal, l.action, l.target_table, l.target_id, l.before, l.after
    from platform_audit_log l left join profiles p on p.id = l.actor
    where (p_before is null or l.id < p_before) and (p_table is null or l.target_table = p_table)
    order by l.id desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) x);
end $$;

-- Existing admin functions: the role's permission instead of «any admin» --------------------------------
-- Each is the live version (node scripts/db-map.cjs NAME) with only its first permission line changed.

-- live version: 20261212000120_app_store_safeguards.sql
create or replace function admin_accounts(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := trim(coalesce(p_q, ''));
begin
  if not platform_can('accounts.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if length(q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone, 'role', p.role, 'created_at', p.created_at,
      'owns', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'is_verified', s.is_verified,
                 'live_bookings', (select count(*) from tickets t where t.shop_id = s.id and t.status in ('requested', 'booked', 'queued', 'called', 'serving')),
                 'team', (select count(*) from chairs c where c.shop_id = s.id and c.profile_id is not null and c.profile_id <> p.id),
                 'pending_invoices', (select count(*) from invoices i where i.shop_id = s.id and i.status = 'pending'),
                 'paid_invoices', (select count(*) from invoices i where i.shop_id = s.id and i.status = 'paid'),
                 'receipts', (select count(*) from receipts r where r.shop_id = s.id)) order by s.created_at)
               from shops s where s.owner_id = p.id and s.deleted_at is null), '[]'::jsonb),
      'works_at', coalesce((select jsonb_agg(distinct s.name) from chairs c join shops s on s.id = c.shop_id
                            where c.profile_id = p.id and s.owner_id <> p.id and s.deleted_at is null), '[]'::jsonb)) as x
    from profiles p
    where p.deleted_at is null and p.role <> 'admin'
      and (p.role = 'barber' or exists (select 1 from shops where owner_id = p.id) or exists (select 1 from chairs where profile_id = p.id))
      and (p.id::text = q or p.full_name ilike '%' || q || '%'
           or (regexp_replace(q, '[^0-9+]', '', 'g') <> '' and coalesce(p.phone, '') like '%' || regexp_replace(q, '[^0-9+]', '', 'g') || '%'))
    order by p.full_name limit 30) y), '[]'::jsonb);
end $$;

-- live version: 20261212000120_app_store_safeguards.sql
create or replace function admin_deletion_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('accounts.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone,
          'requested_at', r.requested_at) order by r.requested_at)
    from account_deletion_requests r join profiles p on p.id = r.user_id where p.deleted_at is null), '[]'::jsonb);
end $$;

-- live version: 20261208000201_admin_delete_account.sql
create or replace function admin_delete_account(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p profiles; s record; c record; r jsonb; shops_ uuid[] := '{}'; pics text[] := '{}';
        n_tk int := 0; n_inv int := 0; n_team int := 0; n_chairs int := 0; n_own int;
begin
  if not platform_can('accounts.delete', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_user = auth.uid() then raise exception 'مينفعش تمسح حسابك من هنا.' using errcode = 'P0001', hint = 'own_account'; end if;
  select * into p from profiles where id = p_user for update;
  if p.id is null then raise exception 'الحساب ده مش موجود.' using errcode = 'P0001', hint = 'account_not_found'; end if;
  if p.deleted_at is not null then return jsonb_build_object('already', true, 'shops', '[]'::jsonb, 'photos', '[]'::jsonb); end if;
  if p.role = 'admin' then raise exception 'ده حساب إدارة. شيل صلاحية الإدارة الأول.' using errcode = 'P0001', hint = 'admin_account'; end if;

  -- 1. every shop they own is closed
  for s in select id from shops where owner_id = p_user and deleted_at is null order by created_at loop
    pics := pics || coalesce((select sh.photos from shops sh where sh.id = s.id), '{}');
    r := close_deleted_shop(s.id);
    n_tk := n_tk + (r->>'bookings')::int; n_inv := n_inv + (r->>'invoices')::int; n_team := n_team + (r->>'team')::int;
    shops_ := shops_ || s.id;
  end loop;

  -- 2. chairs in other people's shops: unlinked, the owner told
  for c in select ch.id, ch.shop_id, ch.barber_name, sh.owner_id, bp.photo_url from chairs ch join shops sh on sh.id = ch.shop_id
           left join barber_profiles bp on bp.chair_id = ch.id
           where ch.profile_id = p_user loop
    update attendance set out_at = now() where shop_id = c.shop_id and profile_id = p_user and out_at is null;
    update chairs set profile_id = null, role = 'barber' where id = c.id;
    update barber_profiles set photo_url = null, bio = '' where chair_id = c.id;
    if c.photo_url is not null then pics := pics || c.photo_url; end if;
    perform notify_user(c.owner_id, c.shop_id, 'warn', 'حساب حلاق اتمسح',
      format('حساب %s اتمسح، فاتفصل عن كرسيه. الكرسي فاضل باسمه، وتقدر تشيله أو تديه لحد تاني من «الفريق».', c.barber_name));
    n_chairs := n_chairs + 1;
  end loop;

  -- 3. as a customer, and the personal data (same as a customer's own deletion)
  n_own := erase_customer_bookings(p_user);
  update tickets set name = 'زبون', phone = null where customer_id = p_user;
  update home_requests set address = '', notes = '' where customer_id = p_user;
  update home_messages set body = '—' where sender = p_user;
  delete from favorites where customer_id = p_user;
  delete from push_subs where user_id = p_user;
  delete from push_tokens where user_id = p_user;
  delete from recovery_emails where user_id = p_user;
  delete from notifications where user_id = p_user;
  delete from booking_requests where customer_id = p_user;
  update profiles set full_name = 'زبون', phone = null, phone_verified = false, deleted_at = now() where id = p_user;

  return jsonb_build_object('already', false, 'shops', to_jsonb(shops_), 'photos', to_jsonb(pics),
    'bookings_cancelled', n_tk + n_own, 'invoices_voided', n_inv, 'team_unlinked', n_team, 'chairs_unlinked', n_chairs);
end $$;

-- live version: 20261116000200_admin_listings.sql
create or replace function admin_add_listing(p_name text, p_lat double precision, p_lng double precision, p_phone text,
                                             p_whatsapp text default null, p_address text default '', p_hours text default '',
                                             p_consent boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  if not platform_can('listings') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if not coalesce(p_consent, false) then raise exception 'لازم الحلاق يوافق إن محله يظهر على احلقلي.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسم المحل.' using errcode = 'P0001'; end if;
  if p_lat not between 21 and 32 or p_lng not between 24 and 37 then raise exception 'المكان لازم يكون جوه مصر.' using errcode = 'P0001'; end if;
  if coalesce(p_phone, '') !~ '^(01[0125][0-9]{8}|0[2-9][0-9]{7,8})$' then raise exception 'رقم التليفون مش مظبوط.' using errcode = 'P0001'; end if;
  if p_whatsapp is not null and p_whatsapp <> '' and p_whatsapp !~ '^01[0125][0-9]{8}$' then raise exception 'رقم الواتساب لازم يكون موبايل.' using errcode = 'P0001'; end if;
  insert into listings (source, source_id, name, lat, lng, phone, whatsapp, address, hours, added_by, consent_at)
  values ('manual', 'manual/' || gen_random_uuid(), trim(p_name), p_lat, p_lng, p_phone, nullif(p_whatsapp, ''),
          left(coalesce(p_address, ''), 160), left(coalesce(p_hours, ''), 120), auth.uid(), now())
  returning id into id_;
  return id_;
end $$;

-- live version: 20261116000100_listings.sql
create or replace function admin_listing(p_listing uuid, p_hidden boolean, p_claimed_shop uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('listings') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  update listings set hidden = coalesce(p_hidden, hidden), claimed_shop_id = coalesce(p_claimed_shop, claimed_shop_id), updated_at = now()
    where id = p_listing;
  update listing_requests set handled_at = now() where listing_id = p_listing and handled_at is null;
end $$;

-- live version: 20261116000200_admin_listings.sql
create or replace function admin_listing_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('listings') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'listing_id', r.listing_id, 'listing', l.name, 'kind', r.kind, 'name', r.name,
                                        'phone', r.phone, 'note', r.note, 'created_at', r.created_at) order by r.created_at desc)
    from listing_requests r join listings l on l.id = r.listing_id
    where r.handled_at is null), '[]'::jsonb);
end $$;

-- live version: 20261116000200_admin_listings.sql
create or replace function admin_listing_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('listings') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'total', (select count(*) from listings where not hidden),
    'with_phone', (select count(*) from listings where not hidden and phone is not null),
    'manual', (select count(*) from listings where not hidden and source = 'manual'),
    'open_requests', (select count(*) from listing_requests where handled_at is null));
end $$;

-- live version: 20261212000146_customer_search.sql
create or replace function admin_shops(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || trim(coalesce(p_q, '')) || '%';
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'deleted_at') is not null, (x->>'created_at') desc) from (
    select jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'area', s.area, 'is_verified', s.is_verified,
             'everywhere', s.everywhere, 'badge', s.badge, 'is_open', s.is_open, 'state', sub_state(s.id),
             'featured_until', case when s.featured_until > now() then s.featured_until end,
             'plan', pl.name, 'owner', p.full_name, 'phone', p.phone, 'created_at', s.created_at, 'deleted_at', s.deleted_at,
             'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
             'bookings_30d', (select count(*) from tickets t where t.shop_id = s.id and t.source = 'app' and t.created_at > now() - interval '30 days'),
             'used', coalesce(u.tickets, 0), 'limit', pl.monthly_tickets,
             'usage_pct', case when pl.monthly_tickets is null then null else round(coalesce(u.tickets, 0) * 100.0 / pl.monthly_tickets)::int end) as x
    from shops s left join profiles p on p.id = s.owner_id
         left join subscriptions su on su.shop_id = s.id left join plans pl on pl.key = su.plan
         left join shop_usage u on u.shop_id = s.id and u.month = month_key(now())
    where s.name ilike q or s.area ilike q or coalesce(p.phone, '') ilike q or coalesce(p.full_name, '') ilike q
    order by s.deleted_at is not null, s.created_at desc limit 200) y), '[]'::jsonb);
end $$;

-- live version: 20261212000142_shop_review_reason.sql
create or replace function admin_pending_shops() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng,
      'owner', p.full_name, 'phone', p.phone, 'chairs', (select count(*) from chairs c where c.shop_id = s.id),
      'created_at', s.created_at, 'google_place_id', s.google_place_id,
      'plan_name', (select pl.name from subscriptions su join plans pl on pl.key = su.plan where su.shop_id = s.id),
      'approval_status', s.approval_status, 'approval_reason', s.approval_reason,
      'approval_note', s.approval_note, 'approval_at', s.approval_at)
      order by (s.approval_status = 'resubmitted') desc nulls last, s.created_at)
    from shops s join profiles p on p.id = s.owner_id
    where not s.is_verified and s.deleted_at is null), '[]'::jsonb);
end $$;

-- live version: 20261208000201_admin_delete_account.sql
create or replace function admin_stats(p_days int default 14) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d int := least(greatest(coalesce(p_days, 14), 1), 90); since timestamptz;
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  since := now() - make_interval(days => d);
  return jsonb_build_object(
    'days', d,
    'shops', (select count(*) from shops where deleted_at is null),
    'shops_live', (select count(*) from shops s where s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace')),
    'shops_pending', (select count(*) from shops where not is_verified and deleted_at is null),
    'shops_trial', (select count(*) from subscriptions su join shops s on s.id = su.shop_id
                    where su.status = 'trial' and su.trial_ends_at > now() and s.deleted_at is null),
    'shops_paying', (select count(*) from subscriptions where status = 'active' and period_end > now()),
    'shops_new', (select count(*) from shops where created_at > since and deleted_at is null),
    'customers', (select count(*) from profiles where role = 'customer' and deleted_at is null),
    'customers_new', (select count(*) from profiles where role = 'customer' and created_at > since and deleted_at is null),
    'bookings', (select count(*) from tickets where source = 'app' and created_at > since),
    'accepted', (select count(*) from tickets where source = 'app' and created_at > since and status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show')),
    'rejected', (select count(*) from tickets where source = 'app' and created_at > since and status in ('rejected', 'expired')),
    'finished', (select count(*) from tickets where created_at > since and status in ('done', 'paid')),
    'no_shows', (select count(*) from tickets where created_at > since and status = 'no_show'),
    'home_requests', (select count(*) from home_requests where created_at > since),
    'revenue_month_egp', (select coalesce(sum(egp), 0) from invoices where status = 'paid' and settled_at >= date_trunc('month', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo'),
    'revenue_period_egp', (select coalesce(sum(egp), 0) from invoices where status = 'paid' and settled_at > since),
    'payments_waiting', (select count(*) from invoices where status = 'pending' and submitted_at is not null),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'bookings', b, 'finished', f) order by day) from (
        select (created_at at time zone 'Africa/Cairo')::date as day, count(*) filter (where source = 'app') as b,
               count(*) filter (where status in ('done', 'paid')) as f
        from tickets where created_at > since group by 1) x), '[]'::jsonb),
    'by_area', coalesce((select jsonb_agg(jsonb_build_object('area', area, 'n', n) order by n desc) from (
        select coalesce(nullif(split_part(area, '،', 1), ''), 'من غير منطقة') as area, count(*) as n from shops where is_verified group by 1 order by 2 desc limit 10) x), '[]'::jsonb)
  );
end $$;

-- live version: 20261212000147_review_suggestions_edit_sort.sql
create or replace function admin_reviews(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('moderation') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('ticket_id', r.ticket_id, 'shop', s.name, 'stars', r.stars, 'comment', r.comment, 'reply', r.reply,
             'hidden', r.hidden, 'hidden_reason', r.hidden_reason, 'at', r.created_at, 'edited_at', r.edited_at,
             'name', coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'زبون')) as x
    from reviews r join shops s on s.id = r.shop_id left join profiles p on p.id = r.customer_id
    order by r.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) y), '[]'::jsonb);
end $$;

-- live version: 20261212000147_review_suggestions_edit_sort.sql
create or replace function admin_review_hide(p_ticket uuid, p_hidden boolean, p_reason text default 'اتبلغ عنه وراجعته الإدارة') returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid; why text := left(trim(coalesce(p_reason, '')), 200);
begin
  if not platform_can('moderation') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if coalesce(p_hidden, true) and length(why) < 3 then raise exception 'اكتب سبب الإخفاء.' using errcode = 'P0001'; end if;
  update reviews set hidden = coalesce(p_hidden, true), hidden_reason = case when coalesce(p_hidden, true) then why end
    where ticket_id = p_ticket returning shop_id into sid;
  if sid is not null then perform shop_rating_recount(sid); end if;
end $$;

-- live version: 20261212000120_app_store_safeguards.sql
create or replace function admin_safety_reports() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('moderation') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from (
    select a.id, a.kind, a.created_at, case a.kind
      when 'booking' then (select body from booking_messages where id = a.content_id::bigint)
      when 'home' then (select body from home_messages where id = a.content_id::bigint)
      when 'review' then (select comment from reviews where safety_id = a.content_id::uuid)
      when 'reply' then (select reply from reviews where safety_id = a.content_id::uuid)
    end as body
    from safety_reports a where a.resolved_at is null order by a.created_at limit 100
  ) r), '[]'::jsonb);
end $$;

-- live version: 20261212000120_app_store_safeguards.sql
create or replace function admin_safety_resolve(p_report bigint, p_hide boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r safety_reports;
begin
  if not platform_can('moderation') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into r from safety_reports where id = p_report and resolved_at is null for update;
  if not found then return; end if;
  if p_hide then
    if r.kind = 'review' then
      perform admin_review_hide((select ticket_id from reviews where safety_id = r.content_id::uuid), true);
    else
      insert into safety_hidden(kind, content_id) values (r.kind, r.content_id) on conflict do nothing;
    end if;
    update safety_reports set resolved_at = now() where kind = r.kind and content_id = r.content_id;
  else
    update safety_reports set resolved_at = now() where id = r.id;
  end if;
end $$;

-- live version: 20261212000100_admin_books.sql
create or replace function admin_books(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz := (p_from::timestamp at time zone 'Africa/Cairo'); t1 timestamptz := ((p_to + 1)::timestamp at time zone 'Africa/Cairo');
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_to < p_from or p_to - p_from > 800 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return (with paid as (
      select i.*, pl.name as plan_name from invoices i join plans pl on pl.key = i.plan
      where i.status = 'paid' and coalesce(i.settled_at, i.created_at) >= t0 and coalesce(i.settled_at, i.created_at) < t1
    ), exp as (
      select * from platform_expenses where voided_at is null and day between p_from and p_to
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'revenue_egp', (select coalesce(sum(egp), 0) from paid),
      'revenue_usd', (select coalesce(sum(usd), 0) from paid),
      'invoices', (select count(*) from paid),
      'discounts_egp', (select coalesce(sum(greatest(coalesce(usd_full, usd) - usd, 0) * egp_per_usd), 0)::int from paid),
      'by_month', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'egp', e, 'usd', u, 'n', n) order by m) from (
          select to_char(coalesce(settled_at, created_at) at time zone 'Africa/Cairo', 'YYYY-MM') m, sum(egp) e, sum(usd) u, count(*) n from paid group by 1) x), '[]'::jsonb),
      'by_plan', coalesce((select jsonb_agg(jsonb_build_object('plan', plan_name, 'egp', e, 'n', n) order by e desc) from (
          select plan_name, sum(egp) e, count(*) n from paid group by 1) x), '[]'::jsonb),
      'by_method', coalesce((select jsonb_agg(jsonb_build_object('method', provider, 'egp', e, 'n', n) order by e desc) from (
          select provider, sum(egp) e, count(*) n from paid group by 1) x), '[]'::jsonb),
      'mrr_egp', (select coalesce(sum(case when su.cycle = 'year' then (plan_quote(su.plan, 'month')->>'egp')::numeric * 10 / 12
                                            else (plan_quote(su.plan, 'month')->>'egp')::numeric end), 0)::int
                  from subscriptions su join shops s on s.id = su.shop_id join plans pl on pl.key = su.plan and pl.active
                  where s.deleted_at is null and sub_state(s.id) = 'active'),
      'shops', (select jsonb_object_agg(st, n) from (select sub_state(s.id) st, count(*) n from shops s where s.deleted_at is null group by 1) x),
      'unpaid', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'shop', s.name, 'plan', pl.name, 'egp', i.egp, 'created_at', i.created_at,
                                                              'submitted', i.submitted_at is not null, 'days', (now()::date - i.created_at::date)) order by i.created_at)
                          from invoices i join shops s on s.id = i.shop_id join plans pl on pl.key = i.plan
                          where i.status = 'pending' and s.deleted_at is null), '[]'::jsonb),
      'overdue', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'shop', s.name, 'state', sub_state(s.id), 'plan', pl.name,
                                                               'until', coalesce(su.period_end, su.trial_ends_at)) order by coalesce(su.period_end, su.trial_ends_at))
                           from shops s join subscriptions su on su.shop_id = s.id join plans pl on pl.key = su.plan
                           where s.deleted_at is null and sub_state(s.id) in ('grace', 'ended')), '[]'::jsonb),
      'expenses', (select coalesce(sum(amount), 0) from exp),
      'expenses_by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'amount', a) order by a desc) from (
          select category, sum(amount) a from exp group by 1) x), '[]'::jsonb),
      'expense_list', coalesce((select jsonb_agg(to_jsonb(e) order by e.day desc, e.created_at desc) from (
          select * from platform_expenses where day between p_from and p_to order by day desc limit 300) e), '[]'::jsonb),
      'profit_egp', (select coalesce(sum(egp), 0) from paid) - (select coalesce(sum(amount), 0) from exp)));
end $$;

-- live version: 20261212000100_admin_books.sql
create or replace function admin_expense_add(p_category text, p_amount numeric, p_note text default '', p_day date default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_category not in ('hosting', 'messaging', 'ads', 'domain', 'tools', 'salaries', 'other') then raise exception 'اختار النوع.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then raise exception 'اكتب المبلغ.' using errcode = 'P0001'; end if;
  insert into platform_expenses (day, category, amount, note, created_by)
  values (coalesce(p_day, (now() at time zone 'Africa/Cairo')::date), p_category, round(p_amount, 2), left(trim(coalesce(p_note, '')), 160), auth.uid())
  returning id into id_;
  return id_;
end $$;

-- live version: 20261212000100_admin_books.sql
create or replace function admin_expense_void(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  update platform_expenses set voided_at = now(), voided_by = auth.uid() where id = p_id and voided_at is null;
end $$;

-- live version: 20261212000121_transfer_receipts.sql
create or replace function admin_confirm_payment(p_invoice uuid, p_ok boolean, p_reason text default '') returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices;
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into inv from invoices where id = p_invoice for update;
  if inv.id is null or inv.status <> 'pending' then raise exception 'الدفعة دي اتراجعت قبل كده.' using errcode = 'P0001'; end if;
  if inv.submitted_at is null or inv.provider not in ('vodafone_cash','instapay') then
    raise exception 'الحلاق لسه ما بعتش التحويل للمراجعة.' using errcode = 'P0001';
  end if;
  if p_ok then
    perform settle_invoice(inv.id, true, 'manual:' || inv.id);
  else
    update invoices set reject_reason = nullif(left(trim(coalesce(p_reason, '')), 200), '') where id = inv.id;
    update invoices set status = 'failed', settled_at = now() where id = inv.id;
    perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'warn', 'الدفعة ما اتأكدتش',
      coalesce(nullif(trim(p_reason), ''), 'الفلوس ما وصلتش. راجع التحويل وابعت تاني، أو كلّم الدعم.'));
  end if;
end $$;

-- live version: 20261212000121_transfer_receipts.sql
create or replace function admin_pending_payments() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'shop', s.name, 'owner_phone', pr.phone, 'plan', p.name, 'cycle', i.cycle,
                     'egp', i.egp, 'method', i.provider, 'payer', i.payer, 'ref', i.payer_ref, 'submitted_at', i.submitted_at,
                     'has_receipt', exists (select 1 from subscription_transfer_receipts r where r.invoice_id = i.id)) order by i.submitted_at)
                   from invoices i join shops s on s.id = i.shop_id join plans p on p.key = i.plan left join profiles pr on pr.id = s.owner_id
                   where i.status = 'pending' and i.submitted_at is not null), '[]'::jsonb);
end $$;

-- live version: 20261212000121_transfer_receipts.sql
create or replace function admin_payment_history(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('id', i.id, 'shop', s.name, 'plan', p.name, 'cycle', i.cycle, 'egp', i.egp, 'method', i.provider,
             'status', i.status, 'has_receipt', exists (select 1 from subscription_transfer_receipts r where r.invoice_id = i.id), 'payer', i.payer, 'ref', i.payer_ref, 'reason', i.reject_reason, 'at', coalesce(i.settled_at, i.created_at)) as x
    from invoices i join shops s on s.id = i.shop_id join plans p on p.key = i.plan
    where i.status in ('paid', 'failed')
    order by coalesce(i.settled_at, i.created_at) desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) y), '[]'::jsonb);
end $$;

-- live version: 20261212000121_transfer_receipts.sql
create or replace function admin_subscription_receipt(p_invoice uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return (select jsonb_build_object('mime', mime, 'image', replace(encode(image, 'base64'), chr(10), ''))
    from subscription_transfer_receipts where invoice_id = p_invoice);
end $$;

-- live version: 20261212000148_referral_rewards_and_promo_codes.sql
create or replace function admin_coupons() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'pct', c.pct, 'amount', c.amount_egp,
           'months', c.free_months, 'plans', to_jsonb(c.plans), 'cycles', to_jsonb(c.cycles), 'active', c.active,
           'expires_at', c.expires_at, 'note', c.note, 'legacy_max_uses', c.legacy_max_uses,
           'uses', (select count(*) from invoices i where i.coupon = c.code and i.status in ('pending', 'paid')),
           'used_by', (select s.name from invoices i join shops s on s.id = i.shop_id
                       where i.coupon = c.code and i.status in ('pending', 'paid') order by i.created_at limit 1))
         order by c.created_at desc) from coupons c), '[]'::jsonb);
end $$;

-- live version: 20261212000148_referral_rewards_and_promo_codes.sql
create or replace function admin_coupon_save(p_code text, p_kind text, p_value int, p_expires_at timestamptz,
                                             p_plans text[] default null, p_cycles text[] default null,
                                             p_note text default '', p_active boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text := coupon_norm(p_code); pl text[] := nullif(p_plans, '{}'); cy text[] := nullif(p_cycles, '{}');
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if k !~ '^[A-Z0-9_-]{3,20}$' then raise exception 'الكود من ٣ لـ ٢٠ حرف إنجليزي أو رقم.' using errcode = 'P0001'; end if;
  if p_kind not in ('pct', 'amount', 'period') then raise exception 'نوع الكوبون مش مظبوط.' using errcode = 'P0001'; end if;
  if p_kind = 'pct' and (p_value is null or p_value not between 1 and 100) then
    raise exception 'الخصم من ١ لـ ١٠٠٪.' using errcode = 'P0001';
  elsif p_kind = 'amount' and (p_value is null or p_value not between 1 and 1000000) then
    raise exception 'اكتب مبلغ الخصم بالجنيه.' using errcode = 'P0001';
  elsif p_kind = 'period' and (p_value is null or p_value not between 1 and 12) then
    raise exception 'المدة الببلاش من شهر لـ ١٢ شهر.' using errcode = 'P0001';
  end if;
  if p_expires_at is null then raise exception 'لازم تحدد آخر يوم للكوبون.' using errcode = 'P0001'; end if;
  if p_expires_at <= now() then raise exception 'آخر يوم لازم يكون بعد النهارده.' using errcode = 'P0001'; end if;
  if pl is not null and exists (select 1 from unnest(pl) x where not exists (select 1 from plans where key = x)) then
    raise exception 'في باقة مش موجودة.' using errcode = 'P0001';
  end if;
  if cy is not null and not (cy <@ array['month', 'year']) then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  if p_kind = 'period' then cy := array['month']; end if;   -- a free period starts like a monthly plan
  if exists (select 1 from invoices where coupon = k and status in ('pending', 'paid')) then
    raise exception 'الكوبون ده اتستخدم. تقدر توقفه بس.' using errcode = 'P0001';
  end if;
  insert into coupons (code, kind, pct, amount_egp, free_months, plans, cycles, active, max_uses, expires_at, note)
  values (k, p_kind, case when p_kind = 'pct' then p_value end, case when p_kind = 'amount' then p_value end,
          case when p_kind = 'period' then p_value end, pl, cy, coalesce(p_active, true), 1, p_expires_at,
          left(trim(coalesce(p_note, '')), 80))
  on conflict (code) do update set kind = excluded.kind, pct = excluded.pct, amount_egp = excluded.amount_egp,
    free_months = excluded.free_months, plans = excluded.plans, cycles = excluded.cycles, active = excluded.active,
    expires_at = excluded.expires_at, note = excluded.note;
  return (select x from jsonb_array_elements(admin_coupons()) x where x->>'code' = k);
end $$;

-- live version: 20261212000148_referral_rewards_and_promo_codes.sql
create or replace function admin_coupon_set_active(p_code text, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  update coupons set active = coalesce(p_active, false) where code = coupon_norm(p_code);
  if not found then raise exception 'الكوبون ده مش موجود.' using errcode = 'P0001'; end if;
end $$;

-- live version: 20261212000148_referral_rewards_and_promo_codes.sql
create or replace function admin_referral_settings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return jsonb_build_object('invitee_months', referral_invitee_months(),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'shop', s.name, 'kind', r.kind, 'months', r.months,
                 'status', r.status, 'note', r.note, 'at', r.created_at) order by r.created_at desc)
               from (select * from shop_rewards order by created_at desc limit 100) r join shops s on s.id = r.shop_id), '[]'::jsonb));
end $$;

-- live version: 20261212000148_referral_rewards_and_promo_codes.sql
create or replace function admin_set_invitee_reward(p_months int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_months is null or p_months not between 0 and 3 then raise exception 'مكافأة المحل المدعو من ٠ لـ ٣ شهور.' using errcode = 'P0001'; end if;
  insert into app_settings (key, value, updated_by) values ('referral', jsonb_build_object('invitee_months', p_months), auth.uid())
  on conflict (key) do update set value = app_settings.value || excluded.value, updated_at = now(), updated_by = auth.uid();
end $$;

-- live version: 20261212000148_referral_rewards_and_promo_codes.sql
create or replace function admin_reward_refuse(p_id uuid, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  update shop_rewards set status = 'refused', note = left(note || ' · ' || coalesce(nullif(trim(p_note), ''), 'رفض من الإدارة'), 120)
    where id = p_id and status = 'pending';
  if not found then raise exception 'المكافأة دي مش مستنية.' using errcode = 'P0001'; end if;
end $$;

-- live version: 20261212000146_customer_search.sql
create or replace function admin_set_featured(p_shop uuid, p_days int) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare until timestamptz;
begin
  if not platform_can('listings') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_days is not null and (p_days < 0 or p_days > 366) then
    raise exception 'المدة لازم تكون من 0 لـ 366 يوم.' using errcode = 'P0001';
  end if;
  until := case when coalesce(p_days, 0) = 0 then null else now() + make_interval(days => p_days) end;
  update shops set featured_until = until where id = p_shop and deleted_at is null;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  return until;
end $$;

-- live version: 20261212000127_plans_v2_system_tier.sql
create or replace function admin_plans() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('plans.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'tier', p.tier, 'active', p.active,
            'egp_month', (plan_quote(p.key, 'month')->>'egp')::int, 'egp_per_usd', (plan_quote(p.key, 'month')->>'egp_per_usd')::numeric,
            'monthly_tickets', p.monthly_tickets, 'discount_pct', p.discount_pct,
            'max_staff', p.max_staff, 'max_chairs', p.max_chairs) order by p.sort), '[]'::jsonb)
          from plans p where p.active);
end $$;

-- live version: 20261208000000_admin_plan_prices.sql
create or replace function admin_set_plan(p_plan text, p_egp_month int, p_monthly_tickets int, p_discount_pct int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pl plans; rate numeric;
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into pl from plans where key = p_plan and active for update;
  if pl.key is null then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001', hint = 'plan_not_found'; end if;
  rate := (plan_quote(p_plan, 'month')->>'egp_per_usd')::numeric;
  if p_egp_month is null or p_egp_month < rate or p_egp_month > 100000 or p_egp_month % rate <> 0 then
    raise exception 'السعر لازم يكون من % لـ 100٬000 جنيه، ومضاعفات %.', rate::int, rate::int using errcode = 'P0001', hint = 'bad_price';
  end if;
  if p_monthly_tickets is not null and p_monthly_tickets not between 1 and 1000000 then
    raise exception 'عدد العملاء في الشهر لازم يكون رقم موجب، أو فاضي يعني من غير حد.' using errcode = 'P0001', hint = 'bad_limit';
  end if;
  if p_discount_pct is null or p_discount_pct not between 0 and 90 then
    raise exception 'خصم أول شهر مدفوع من 0 لـ 90%%.' using errcode = 'P0001', hint = 'bad_discount';
  end if;
  update plans set usd = (p_egp_month / rate)::int, monthly_tickets = p_monthly_tickets, discount_pct = p_discount_pct
  where key = p_plan;
  return (select x from jsonb_array_elements(admin_plans()) x where x->>'key' = p_plan);
end $$;

-- live version: 20261212000127_plans_v2_system_tier.sql
create or replace function admin_set_plan_limits(p_plan text, p_max_staff int, p_max_chairs int) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if not exists (select 1 from plans where key = p_plan and active) then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001'; end if;
  if p_max_staff is not null and p_max_staff not between 0 and 10000 then raise exception 'عدد العمال مش مظبوط.' using errcode = 'P0001'; end if;
  if p_max_chairs is not null and p_max_chairs not between 1 and 10000 then raise exception 'عدد الكراسي مش مظبوط.' using errcode = 'P0001'; end if;
  update plans set max_staff = p_max_staff, max_chairs = p_max_chairs where key = p_plan;
  return (select x from jsonb_array_elements(admin_plans()) x where x->>'key' = p_plan);
end $$;

-- live version: 20261122000000_manual_payments.sql
create or replace function admin_set_pay_targets(p_vodafone text, p_instapay text, p_instapay_link text default null, p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v text := nullif(regexp_replace(coalesce(p_vodafone, ''), '\D', '', 'g'), '');
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if v is not null and v !~ '^01[0125][0-9]{8}$' then raise exception 'رقم فودافون كاش لازم 11 رقم.' using errcode = 'P0001'; end if;
  if p_instapay_link is not null and p_instapay_link <> '' and p_instapay_link !~ '^https://' then
    raise exception 'لينك إنستاباي لازم يبدأ بـ https://' using errcode = 'P0001';
  end if;
  insert into app_settings (key, value, updated_by) values ('pay_targets', jsonb_strip_nulls(jsonb_build_object(
      'vodafone', v, 'instapay', nullif(trim(coalesce(p_instapay, '')), ''), 'instapay_link', nullif(trim(coalesce(p_instapay_link, '')), ''),
      'name', nullif(trim(coalesce(p_name, '')), ''))), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
end $$;

-- live version: 20261212000220_launch_offer_dates.sql
create or replace function admin_launch_offer() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('plans.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select value from app_settings where key = 'launch_offer'), '{}'::jsonb);
end $$;

-- live version: 20261212000220_launch_offer_dates.sql
create or replace function admin_set_launch_offer(p_free_until date, p_launch_on date) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_free_until is null or p_launch_on is null or p_free_until < date '2026-01-01' or p_free_until > date '2030-01-01'
     or p_launch_on < date '2026-01-01' or p_launch_on > date '2030-01-01' then
    raise exception 'راجع التواريخ.' using errcode = 'P0001';
  end if;
  insert into app_settings (key, value, updated_by, updated_at)
  values ('launch_offer', jsonb_build_object('free_until', p_free_until, 'launch_on', p_launch_on), auth.uid(), now())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  return launch_offer_apply();
end $$;

-- Grants -----------------------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['platform_role(uuid)', 'platform_role_perms(text)', 'jwt_claims()', 'mfa_enrolled(uuid)', 'admin_mfa_required()',
                           'platform_aal_ok()', 'platform_recent_mfa(integer)', 'platform_can(text, boolean)', 'platform_audit_protect()',
                           'platform_audit_row()'] loop
    execute format('revoke all on function %s from public', f);
    execute format('revoke all on function %s from anon', f);
    execute format('revoke all on function %s from authenticated', f);
  end loop;
  foreach f in array array['platform_me()', 'admin_mfa_require(boolean)', 'admin_staff_list()', 'admin_set_role(text, text)',
                           'admin_audit_log(integer, bigint, text)'] loop
    execute format('revoke all on function %s from public', f);
    execute format('revoke all on function %s from anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
