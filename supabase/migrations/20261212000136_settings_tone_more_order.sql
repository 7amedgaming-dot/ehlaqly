-- Master plan R8.1 and R8.8: two more personal settings follow the person to other devices:
--   tone  = the sound new requests make ('bell' | 'chime' | 'beep'), next to sound on / off
--   more  = the person's own order of the «المزيد» list (an array of short section keys)
-- Live version copied from 20261211090000_user_settings; only the key list and the checks change.
create or replace function settings_save(p_prefs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare clean jsonb;
begin
  if auth.uid() is null then raise exception 'ادخل الأول.' using errcode = 'P0001'; end if;
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' then raise exception 'الإعدادات مش مظبوطة.' using errcode = 'P0001'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into clean
  from jsonb_each(p_prefs)
  where key in ('theme', 'style', 'lang', 'text', 'motion', 'sound', 'tone', 'vibrate', 'radius', 'start', 'notify', 'more');
  if clean ? 'notify' and jsonb_typeof(clean -> 'notify') <> 'object' then clean := clean - 'notify'; end if;
  if clean ? 'tone' and coalesce(clean ->> 'tone', '') not in ('bell', 'chime', 'beep') then clean := clean - 'tone'; end if;
  if clean ? 'more' and (jsonb_typeof(clean -> 'more') <> 'array' or jsonb_array_length(clean -> 'more') > 40
      or exists (select 1 from jsonb_array_elements(clean -> 'more') e
                 where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z_]{1,24}$')) then
    clean := clean - 'more';
  end if;
  if pg_column_size(clean) > 4096 then raise exception 'الإعدادات كبيرة قوي.' using errcode = 'P0001'; end if;
  insert into user_settings (user_id, prefs, updated_at) values (auth.uid(), clean, now())
  on conflict (user_id) do update set prefs = excluded.prefs, updated_at = now();
  return clean;
end $$;

do $$ begin
  revoke all on function settings_save(jsonb) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function settings_save(jsonb) from anon';
    execute 'grant execute on function settings_save(jsonb) to authenticated';
  end if;
end $$;
