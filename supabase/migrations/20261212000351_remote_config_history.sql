-- Admin 2.0 §26 (owner, 2026-12-09): the app control centre, on top of the switches (migration 222):
--   * gradual rollout: feature_flags.rollout_pct (0–100, default 100 = everyone, so nothing changes today).
--     app_flags() reports «on» for a signed-in person only when they fall inside the percentage (a stable hash of
--     their id and the switch); before sign-in only at 100. «maintenance» and the sign-up switch are always all-or-nothing.
--   * a switch to stop new shops signing up: «shops_signup_closed» (added off). New bookings are untouched.
--   * history and roll back: every change to app_settings and feature_flags is already in the audit log; the admin
--     sees it (admin_config_history) and can put a setting back to its value before one change
--     (admin_config_rollback, «platform», fresh 2FA; the roll back is itself audited).

alter table feature_flags add column if not exists rollout_pct int not null default 100 check (rollout_pct between 0 and 100);
insert into feature_flags (key, enabled, note) values ('shops_signup_closed', false, 'يقفل تسجيل المحلات الجديدة')
on conflict (key) do nothing;

/** Internal: is this switch on for this person (with the rollout percentage)? */
create or replace function flag_on_for(p_key text, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select f.enabled and (f.rollout_pct >= 100
           or (p_user is not null and f.rollout_pct > 0 and abs(hashtext(p_user::text || ':' || f.key)) % 100 < f.rollout_pct))
         from feature_flags f where f.key = p_key), false)
$$;

create or replace function app_flags() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, jsonb_build_object('on', flag_on_for(key, auth.uid()),
           'message', case when flag_on_for(key, auth.uid()) then message else '' end)), '{}'::jsonb)
  from feature_flags
$$;

create or replace function admin_flags() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('platform') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'enabled', enabled, 'message', message, 'note', note,
            'rollout_pct', rollout_pct, 'updated_at', updated_at) order by key), '[]'::jsonb) from feature_flags);
end $$;

create or replace function admin_set_flag_rollout(p_key text, p_pct int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_key in ('maintenance', 'shops_signup_closed') then
    raise exception 'المفتاح ده للكل أو لا حد، من غير نسبة.' using errcode = 'P0001', hint = 'bad_flag';
  end if;
  if p_pct is null or p_pct not between 0 and 100 then raise exception 'النسبة من 0 لـ 100.' using errcode = 'P0001', hint = 'bad_flag'; end if;
  update feature_flags set rollout_pct = p_pct, updated_at = now(), updated_by = auth.uid() where key = p_key;
  if not found then raise exception 'المفتاح ده مش موجود.' using errcode = 'P0001', hint = 'bad_flag'; end if;
end $$;

/** Maintenance and «shops_signup_closed»: refuse what a signed-in person starts on their own; never the team. */
create or replace function maintenance_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or platform_role(auth.uid()) is not null then return new; end if;
  if tg_table_name = 'shops' and flag_on('shops_signup_closed') then
    raise exception 'تسجيل المحلات الجديدة مقفول دلوقتي. كلم خدمة عملاء احلقلي.' using errcode = 'P0001', hint = 'signup_closed';
  end if;
  if not flag_on('maintenance') then return new; end if;
  if tg_table_name = 'tickets' and new.customer_id is distinct from auth.uid() then return new; end if;   -- a shop's walk-in
  raise exception '%', coalesce(nullif((select message from feature_flags where key = 'maintenance'), ''), 'احلقلي في صيانة قصيرة. جرّب كمان شوية.')
    using errcode = 'P0001', hint = 'maintenance';
end $$;

create or replace function admin_config_history(p_limit int default 60) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('platform') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'by', coalesce(p.full_name, ''), 'table', a.target_table,
      'key', a.target_id, 'action', a.action,
      'before', case a.target_table when 'app_settings' then a.before -> 'value'
                 else (a.before - 'updated_at' - 'updated_by') end,
      'after', case a.target_table when 'app_settings' then a.after -> 'value'
                 else (a.after - 'updated_at' - 'updated_by') end,
      'can_undo', a.before is not null and a.action = 'update') order by a.id desc)
    from (select * from platform_audit_log where target_table in ('app_settings', 'feature_flags')
          order by id desc limit least(greatest(coalesce(p_limit, 60), 1), 200)) a
    left join profiles p on p.id = a.actor), '[]'::jsonb);
end $$;

create or replace function admin_config_rollback(p_audit bigint) returns void
language plpgsql security definer set search_path = public as $$
declare a platform_audit_log;
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into a from platform_audit_log where id = p_audit and target_table in ('app_settings', 'feature_flags');
  if a.id is null or a.action <> 'update' or a.before is null then
    raise exception 'التغيير ده مينفعش يترجع.' using errcode = 'P0001';
  end if;
  if a.target_table = 'app_settings' then
    update app_settings set value = a.before -> 'value', updated_at = now(), updated_by = auth.uid() where key = a.target_id;
  else
    update feature_flags set enabled = (a.before ->> 'enabled')::boolean, message = coalesce(a.before ->> 'message', ''),
      note = coalesce(a.before ->> 'note', note), rollout_pct = coalesce((a.before ->> 'rollout_pct')::int, 100),
      updated_at = now(), updated_by = auth.uid() where key = a.target_id;
  end if;
  if not found then raise exception 'الإعداد ده مش موجود دلوقتي.' using errcode = 'P0001'; end if;
end $$;

do $$ begin
  revoke all on function flag_on_for(text, uuid) from public, anon, authenticated;
  revoke all on function admin_set_flag_rollout(text, int), admin_config_history(int), admin_config_rollback(bigint) from public, anon;
  grant execute on function admin_set_flag_rollout(text, int), admin_config_history(int), admin_config_rollback(bigint) to authenticated;
  grant execute on function app_flags() to anon, authenticated;
end $$;
