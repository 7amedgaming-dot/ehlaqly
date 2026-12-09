-- Admin 2.0 §15 (owner, 2026-12-09): suspend and reactivate an account, and sign it out of every device.
-- A suspended account keeps all its data; the person just can't use احلقلي until staff reactivate it.
-- Enforced in the database: require_live_session() (called by require_user / require_staff / require_owner)
-- now also refuses a suspended account, with hint 'session_ended' so the app signs the device out locally.
-- Suspending also deletes the account's rows in auth.sessions, so no device can refresh its token.
-- Who: «accounts.delete» with a fresh 2FA code. Never your own account, a deleted one, or a super admin;
-- another admin-team account only by staff with «platform». The reason is required and the change is in the
-- audit log (profiles is audited). Shops are not touched: a shop is suspended from its own menu.

alter table profiles add column if not exists suspended_at timestamptz;
alter table profiles add column if not exists suspended_reason text check (suspended_reason is null or char_length(suspended_reason) <= 200);
alter table profiles add column if not exists suspended_by uuid references profiles (id) on delete set null;

-- live version: 20261212000325_session_revoke_check.sql, plus the suspension check
create or replace function require_live_session() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not session_alive() then
    raise exception 'الجهاز ده اتعمله خروج. سجّل دخول تاني.' using errcode = 'P0001', hint = 'session_ended';
  end if;
  if auth.uid() is not null and exists (select 1 from profiles where id = auth.uid() and suspended_at is not null) then
    raise exception 'الحساب ده متوقف. كلم خدمة عملاء احلقلي.' using errcode = 'P0001', hint = 'session_ended';
  end if;
end $$;

create or replace function admin_account_suspend(p_user uuid, p_suspend boolean, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p profiles; why text := nullif(left(btrim(coalesce(p_reason, '')), 200), ''); ended int := 0;
begin
  if not platform_can('accounts.delete', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into p from profiles where id = p_user for update;
  if p.id is null then raise exception 'الحساب ده مش موجود.' using errcode = 'P0001'; end if;
  if p.id = auth.uid() then raise exception 'مينفعش توقف حسابك.' using errcode = 'P0001'; end if;
  if p.deleted_at is not null then raise exception 'الحساب ده اتمسح.' using errcode = 'P0001'; end if;
  if platform_role(p.id) = 'super_admin' then raise exception 'مينفعش توقف حساب المدير العام.' using errcode = 'P0001'; end if;
  if p.role = 'admin' and not platform_can('platform') then raise exception 'حسابات فريق الإدارة بيوقفها المدير بس.' using errcode = 'P0001'; end if;
  if why is null or char_length(why) < 5 then raise exception 'اكتب السبب (5 حروف على الأقل).' using errcode = 'P0001'; end if;
  if coalesce(p_suspend, true) then
    if p.suspended_at is null then
      update profiles set suspended_at = now(), suspended_reason = why, suspended_by = auth.uid() where id = p.id;
    end if;
    delete from auth.sessions where user_id = p.id;
    get diagnostics ended = row_count;
  else
    if p.suspended_at is null then return jsonb_build_object('suspended', false, 'sessions_ended', 0); end if;
    -- the reason for reactivating stays in the audit log next to the change
    update profiles set suspended_at = null, suspended_reason = 'رجع: ' || why, suspended_by = auth.uid() where id = p.id;
  end if;
  return jsonb_build_object('suspended', coalesce(p_suspend, true), 'sessions_ended', ended);
end $$;

/** Sign the account out of every device without suspending it (a lost phone, a shared device). */
create or replace function admin_account_sign_out(p_user uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not platform_can('accounts.delete', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_user = auth.uid() then raise exception 'استخدم «خروج من كل الأجهزة» من حسابك.' using errcode = 'P0001'; end if;
  if platform_role(p_user) = 'super_admin' then raise exception 'مينفعش مع حساب المدير العام.' using errcode = 'P0001'; end if;
  delete from auth.sessions where user_id = p_user;
  get diagnostics n = row_count;
  insert into platform_audit_log (actor, actor_role, aal, action, target_table, target_id, before, after)
  values (auth.uid(), platform_role(auth.uid()), jwt_claims() ->> 'aal', 'update', 'auth.sessions', p_user::text, null, jsonb_build_object('signed_out', n));
  return n;
end $$;

-- live version: 20261212000343_admin_reviews_and_accounts.sql, plus suspension and sign-ins
create or replace function admin_account_detail(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p profiles;
begin
  if not platform_can('accounts.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user;
  if p.id is null then raise exception 'الحساب ده مش موجود.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'id', p.id, 'name', p.full_name, 'role', p.role, 'platform_role', platform_role(p.id),
    'phone_last4', case when p.phone is null then null else right(regexp_replace(p.phone, '\D', '', 'g'), 4) end,
    'phone_verified', p.phone_verified, 'created_at', p.created_at, 'deleted_at', p.deleted_at, 'terms_version', p.terms_version,
    'last_sign_in', (select to_jsonb(au) ->> 'last_sign_in_at' from auth.users au where au.id = p.id),
    'devices', (select count(*) from push_subs where user_id = p.id),
    'bookings', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from tickets where customer_id = p.id group by 1) x),
    'last_booking', (select max(created_at) from tickets where customer_id = p.id),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', coalesce(x.group_id, x.id), 'shop', x.shop, 'status', x.status, 'at', x.created_at) order by x.created_at desc), '[]'::jsonb)
               from (select t.id, t.group_id, s.name as shop, t.status, t.created_at from tickets t join shops s on s.id = t.shop_id
                     where t.customer_id = p.id order by t.created_at desc limit 10) x),
    'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'as', k, 'deleted', s.deleted_at is not null)), '[]'::jsonb) from (
                select id, 'owner' as k from shops where owner_id = p.id
                union select shop_id, 'worker' from chairs where profile_id = p.id) l join shops s on s.id = l.id),
    'reviews', (select count(*) from reviews where customer_id = p.id),
    'support', (select jsonb_build_object('open', count(*) filter (where status = 'open'), 'all', count(*)) from support_tickets where requester = p.id),
    'reports_made', (select count(*) from safety_reports where reporter = p.id),
    'suspended_at', p.suspended_at, 'suspended_reason', p.suspended_reason,
    'sessions', (select count(*) from auth.sessions s where s.user_id = p.id),
    'last_seen', (select max(coalesce(s.updated_at, s.created_at)) from auth.sessions s where s.user_id = p.id));
end $$;

do $$ begin
  revoke all on function admin_account_suspend(uuid, boolean, text), admin_account_sign_out(uuid) from public, anon;
  grant execute on function admin_account_suspend(uuid, boolean, text), admin_account_sign_out(uuid) to authenticated;
end $$;
