-- L03-06 / L03-21: every permission check refuses an ended session and a deleted or suspended account at once.
-- require_user / require_staff / require_owner already did; the shop-role and platform checks did not, so a
-- signed-out device could keep using them until its token expired. Grants stay as they are.

-- live version: 20261212000140_shop_roles_audit_log.sql
create or replace function require_shop_perm(p_shop uuid, p_perm text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_live_session();
  if shop_can(p_shop, p_perm) then return; end if;
  if shop_role(p_shop) is null then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  raise exception 'دورك في المحل مش مسموح له بده. كلّم صاحب المحل.' using errcode = 'P0001', hint = 'role_denied';
end $$;

-- live version: 20261212000312_shop_custom_roles.sql
create or replace function shop_role(p_shop uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when not session_alive() then null
    when exists (select 1 from shops where id = p_shop and owner_id = auth.uid() and deleted_at is null) then 'owner'
    else coalesce(
      (select case when c.role = 'custom' then 'custom:' || c.custom_role_id::text else c.role end
        from chairs c join shops s on s.id = c.shop_id
        where c.shop_id = p_shop and c.profile_id = auth.uid() and s.deleted_at is null
        order by case c.role when 'manager' then 1 when 'custom' then 2 when 'accountant' then 3 when 'cashier' then 4 else 5 end limit 1),
      case when is_admin() then 'admin' end)
  end
$$;

-- live version: 20261212000159_staff_payslips_self_service.sql
create or replace function my_chair_id(p_shop uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from chairs where shop_id = p_shop and profile_id = auth.uid() and session_alive() order by position limit 1
$$;

-- live version: 20261212000221_platform_roles_mfa_audit.sql
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(platform_role(auth.uid()) in ('super_admin', 'admin'), false) and session_alive() and platform_aal_ok()
$$;

-- live version: 20261212000221_platform_roles_mfa_audit.sql
create or replace function platform_can(p_perm text, p_sensitive boolean default false) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r text := platform_role(auth.uid());
begin
  if r is null or not (p_perm = any (platform_role_perms(r))) or not session_alive() then return false; end if;
  if not platform_aal_ok() then
    raise exception 'لازم تدخل كود التحقق بخطوتين الأول.' using errcode = 'P0001', hint = 'mfa_required';
  end if;
  if p_sensitive and not platform_recent_mfa() then
    raise exception 'الإجراء ده محتاج كود التحقق تاني. ادخله من تبويب «الأمان».' using errcode = 'P0001', hint = 'mfa_recent';
  end if;
  return true;
end $$;

-- live version: 20261203000000_recovery_email.sql
create or replace function recovery_email_remove() returns void
language sql security definer set search_path = public as $$
  select require_live_session();
  delete from recovery_emails where user_id = auth.uid()
$$;
