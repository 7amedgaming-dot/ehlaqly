-- feature flags and a maintenance switch (phase 15, R25.6)
--
-- feature_flags: one row per switch (key, on / off, an optional message). Only a super admin changes them
--   (admin_set_flag, a sensitive action: 2FA code from the last 15 minutes once the account has a factor).
--   Every change goes to platform_audit_log. Anyone reads them through app_flags() (the screens) and the
--   database rules through flag_on(key).
-- maintenance: while on, the app shows the message, and the database refuses new bookings from customers and
--   new shop sign-ups (triggers). Shops keep serving the customers already booked; the platform team is never
--   refused.

create table if not exists feature_flags (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  enabled boolean not null default false,
  message text not null default '' check (length(message) <= 300),
  note text not null default '' check (length(note) <= 200),   -- what the switch is for (admin only)
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles (id) on delete set null
);
alter table feature_flags enable row level security;
revoke all on table feature_flags from public, anon, authenticated;

insert into feature_flags (key, enabled, message, note) values
  ('maintenance', false, 'احلقلي في صيانة قصيرة. الحجز الجديد هيرجع خلال دقايق.', 'Maintenance: stops new bookings and new shops')
on conflict (key) do nothing;

drop trigger if exists platform_audit on feature_flags;
create trigger platform_audit after insert or update or delete on feature_flags
  for each row execute function platform_audit_row('always', 'key');

/** A switch's state for the database rules. Unknown key = off. */
create or replace function flag_on(p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from feature_flags where key = p_key), false)
$$;

/** The switches for the screens: { key: { on, message } }. Public (also before sign-in). */
create or replace function app_flags() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, jsonb_build_object('on', enabled, 'message', case when enabled then message else '' end)), '{}'::jsonb)
  from feature_flags
$$;

create or replace function admin_flags() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('platform') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'enabled', enabled, 'message', message, 'note', note,
            'updated_at', updated_at) order by key), '[]'::jsonb) from feature_flags);
end $$;

/** Turn a switch on or off, or add a new one. Message and note stay as they are when passed null. */
create or replace function admin_set_flag(p_key text, p_enabled boolean, p_message text default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text := lower(trim(coalesce(p_key, '')));
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if k !~ '^[a-z][a-z0-9_]{1,40}$' then raise exception 'اسم المفتاح بالإنجليزي الصغير والأرقام و _ بس.' using errcode = 'P0001', hint = 'bad_flag'; end if;
  if length(coalesce(p_message, '')) > 300 or length(coalesce(p_note, '')) > 200 then
    raise exception 'الرسالة طويلة.' using errcode = 'P0001', hint = 'bad_flag';
  end if;
  insert into feature_flags (key, enabled, message, note, updated_at, updated_by)
  values (k, coalesce(p_enabled, false), coalesce(trim(p_message), ''), coalesce(trim(p_note), ''), now(), auth.uid())
  on conflict (key) do update set enabled = coalesce(p_enabled, false),
    message = coalesce(trim(p_message), feature_flags.message), note = coalesce(trim(p_note), feature_flags.note),
    updated_at = now(), updated_by = auth.uid();
  return (select jsonb_build_object('key', key, 'enabled', enabled, 'message', message, 'note', note) from feature_flags where key = k);
end $$;

/** Maintenance: refuse what a signed-in person starts on their own (a booking, a new shop); never the team. */
create or replace function maintenance_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not flag_on('maintenance') or auth.uid() is null or platform_role(auth.uid()) is not null then return new; end if;
  if tg_table_name = 'tickets' and new.customer_id is distinct from auth.uid() then return new; end if;   -- a shop's walk-in
  raise exception '%', coalesce(nullif((select message from feature_flags where key = 'maintenance'), ''), 'احلقلي في صيانة قصيرة. جرّب كمان شوية.')
    using errcode = 'P0001', hint = 'maintenance';
end $$;
drop trigger if exists maintenance_guard on tickets;
create trigger maintenance_guard before insert on tickets for each row execute function maintenance_guard();
drop trigger if exists maintenance_guard on shops;
create trigger maintenance_guard before insert on shops for each row execute function maintenance_guard();

do $$
declare f text;
begin
  foreach f in array array['flag_on(text)', 'maintenance_guard()'] loop
    execute format('revoke all on function %s from public', f);
    execute format('revoke all on function %s from anon', f);
    execute format('revoke all on function %s from authenticated', f);
  end loop;
  foreach f in array array['admin_flags()', 'admin_set_flag(text, boolean, text, text)'] loop
    execute format('revoke all on function %s from public', f);
    execute format('revoke all on function %s from anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  grant execute on function app_flags() to anon, authenticated;
end $$;
