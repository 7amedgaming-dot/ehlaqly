-- V4 3.9: the admin home's urgent tasks alert from a number the team chooses (1 by default, 0 = off).
-- Saved in app_settings.ops_alerts, so every change is in the audit log. The counts themselves stay in admin_ops_summary().
create function admin_ops_alerts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return jsonb_build_object(
    'min', jsonb_build_object('shops_pending', 1, 'payments_waiting', 1, 'support_unanswered', 1, 'location_review', 1, 'shops_grace', 1, 'push_backlog', 1)
      || coalesce((select value from app_settings where key = 'ops_alerts'), '{}'::jsonb),
    'can_edit', platform_can('platform'));
end $$;

create function admin_ops_alerts_save(p_min jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_min is null or jsonb_typeof(p_min) <> 'object' or exists (
    select 1 from jsonb_each_text(p_min) x
    where x.key not in ('shops_pending', 'payments_waiting', 'support_unanswered', 'location_review', 'shops_grace', 'push_backlog')
       or coalesce(x.value, '') !~ '^[0-9]{1,3}$') then
    raise exception 'حد التنبيه لازم يكون رقم من 0 لـ 999.' using errcode = 'P0001', hint = 'bad_settings';
  end if;
  insert into app_settings (key, value, updated_at, updated_by) values ('ops_alerts', p_min, now(), auth.uid())
  on conflict (key) do update set value = app_settings.value || excluded.value, updated_at = now(), updated_by = auth.uid();
end $$;

revoke all on function admin_ops_alerts(), admin_ops_alerts_save(jsonb) from public, anon;
grant execute on function admin_ops_alerts(), admin_ops_alerts_save(jsonb) to authenticated;
