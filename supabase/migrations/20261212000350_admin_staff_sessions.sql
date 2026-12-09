-- Admin 2.0 §24 (owner, 2026-12-09): the admin team list shows, per person: last sign-in, whether the account is
-- stopped, their devices (open sessions: browser / app and last active, no IP shown), and how many changes they made
-- in 30 days (from the audit log). The «platform» holder can sign one device out (admin_staff_session_end, fresh
-- 2FA, audited). Stopping a team account uses admin_account_suspend (migration 344), which already needs «platform»
-- for admin accounts and never touches the super admin.

create or replace function admin_staff_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('platform') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('user_id', p.id, 'name', p.full_name, 'phone', p.phone,
            'role', platform_role(p.id), 'role_label', c.name, 'granted_at', r.granted_at, 'mfa', mfa_enrolled(p.id),
            'suspended_at', p.suspended_at, 'suspended_reason', p.suspended_reason,
            'last_sign_in', (select to_jsonb(au) ->> 'last_sign_in_at' from auth.users au where au.id = p.id),
            'actions_30d', (select count(*) from platform_audit_log a where a.actor = p.id and a.at > now() - interval '30 days'),
            'sessions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'device', left(coalesce(to_jsonb(s) ->> 'user_agent', ''), 160),
                  'started', s.created_at, 'last_active', coalesce(s.updated_at, s.created_at)) order by coalesce(s.updated_at, s.created_at) desc)
                from auth.sessions s where s.user_id = p.id), '[]'::jsonb)
          ) order by r.granted_at nulls first), '[]'::jsonb)
          from profiles p left join platform_roles r on r.user_id = p.id
          left join platform_custom_roles c on c.id = r.custom_role_id
          where p.role = 'admin' and p.deleted_at is null);
end $$;

create or replace function admin_staff_session_end(p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select s.user_id into who from auth.sessions s join profiles p on p.id = s.user_id where s.id = p_session and p.role = 'admin';
  if who is null then raise exception 'الجهاز ده مش موجود.' using errcode = 'P0001'; end if;
  if platform_role(who) = 'super_admin' and who <> auth.uid() then
    raise exception 'مينفعش تطلّع المدير العام من أجهزته.' using errcode = 'P0001';
  end if;
  delete from auth.sessions where id = p_session;
  insert into platform_audit_log (actor, actor_role, aal, action, target_table, target_id, before, after)
  values (auth.uid(), platform_role(auth.uid()), jwt_claims() ->> 'aal', 'delete', 'auth.sessions', who::text, null, jsonb_build_object('session', p_session));
end $$;

do $$ begin
  revoke all on function admin_staff_session_end(uuid) from public, anon;
  grant execute on function admin_staff_session_end(uuid) to authenticated;
end $$;
