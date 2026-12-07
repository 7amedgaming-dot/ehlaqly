-- Ehlaqly 2.0 decisions 11, 12, 31: a simple («مبسّط») and a full («كامل») way to show the barber desk.
--   * Display only: plans, roles and every database rule stay the same in both.
--   * shops.desk_view_default: 'easy' for shops made from now on (decision 12: simple is the default for a new barber),
--     'full' for the shops that exist today, so nobody's desk changes under them.
--   * Each person may choose for themselves: user settings key 'desk' = 'auto' (the shop's default) | 'easy' | 'full'.
--     settings_save is copied from its live version (20261212000239_phase_04_more_settings.sql) with 'desk' added.

alter table shops add column if not exists desk_view_default text not null default 'full'
  check (desk_view_default in ('easy', 'full'));
alter table shops alter column desk_view_default set default 'easy';

create or replace function settings_save(p_prefs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare clean jsonb;
begin
  if auth.uid() is null then raise exception 'ادخل الأول.' using errcode = 'P0001'; end if;
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' then raise exception 'الإعدادات مش مظبوطة.' using errcode = 'P0001'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into clean
  from jsonb_each(p_prefs)
  where key in ('theme', 'style', 'lang', 'text', 'motion', 'sound', 'tone', 'vibrate', 'radius', 'start', 'notify', 'more', 'bar', 'desk');
  if clean ? 'notify' and jsonb_typeof(clean -> 'notify') <> 'object' then clean := clean - 'notify'; end if;
  if clean ? 'tone' and coalesce(clean ->> 'tone', '') not in ('bell', 'chime', 'beep') then clean := clean - 'tone'; end if;
  if clean ? 'more' and (jsonb_typeof(clean -> 'more') <> 'array' or jsonb_array_length(clean -> 'more') > 40
      or exists (select 1 from jsonb_array_elements(clean -> 'more') e
                 where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z_]{1,24}$')) then
    clean := clean - 'more';
  end if;
  if clean ? 'bar' and (jsonb_typeof(clean -> 'bar') <> 'array' or jsonb_array_length(clean -> 'bar') > 4
      or exists (select 1 from jsonb_array_elements(clean -> 'bar') e
                 where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z_]{1,24}$')) then
    clean := clean - 'bar';
  end if;
  if clean ? 'desk' and coalesce(clean ->> 'desk', '') not in ('auto', 'easy', 'full') then clean := clean - 'desk'; end if;
  if pg_column_size(clean) > 4096 then raise exception 'الإعدادات كبيرة قوي.' using errcode = 'P0001'; end if;
  insert into user_settings (user_id, prefs, updated_at) values (auth.uid(), clean, now())
  on conflict (user_id) do update set prefs = excluded.prefs, updated_at = now();
  return clean;
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant select (desk_view_default) on public.shops to authenticated';
  end if;
end $$;
