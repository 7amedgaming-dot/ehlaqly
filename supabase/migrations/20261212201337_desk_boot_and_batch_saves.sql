-- Refactor part 9: fewer round trips on the barber desk.
--
-- desk_boot(p_shop): what the desk reads when it opens, in one request. Each part is the existing
-- function, called as the signed-in person (security invoker), so every permission rule stays where it
-- is. A part the person may not read (or that fails) comes back as null and the app reads it on its own,
-- which shows the same error as before.
--
-- shop_services_configure_batch / shop_service_minutes_batch: the catalog's «احفظ» and the shop editor's
-- service minutes, one request each and all-or-nothing, through the existing per-service functions.

create or replace function desk_boot(p_shop uuid) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  owner boolean := false;
  res jsonb := '{}'::jsonb;
  part jsonb;
  k text;
begin
  perform require_staff(p_shop);
  owner := is_shop_owner(p_shop) or is_admin();
  foreach k in array array['acc', 'access', 'entitlements', 'favorites', 'home', 'identity', 'setup'] loop
    if k in ('identity', 'setup') and not coalesce(owner, false) then
      continue;
    end if;
    begin
      part := case k
        when 'acc' then acc_settings_get(p_shop)
        when 'access' then shop_my_access(p_shop)
        when 'entitlements' then shop_entitlements(p_shop)
        when 'favorites' then to_jsonb(desk_favorites_get(p_shop))
        when 'home' then shop_home_status(p_shop)
        when 'identity' then shop_approval_info(p_shop)
        when 'setup' then shop_setup_get(p_shop)
      end;
    exception when others then
      part := null;
    end;
    res := res || jsonb_build_object(k, part);
  end loop;
  return res;
end $$;

create or replace function shop_services_configure_batch(p_shop uuid, p_items jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  it jsonb;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'قائمة الخدمات مش صحيحة.' using errcode = 'P0001';
  end if;
  for it in select value from jsonb_array_elements(p_items) loop
    perform shop_service_configure(p_shop, it->>'key', it->>'name', (it->>'price')::int, (it->>'active')::boolean,
      it->>'description', it->>'photo', (it->>'duration')::int);
  end loop;
end $$;

create or replace function shop_service_minutes_batch(p_shop uuid, p_items jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  it jsonb;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'قائمة الخدمات مش صحيحة.' using errcode = 'P0001';
  end if;
  for it in select value from jsonb_array_elements(p_items) loop
    perform shop_service_minutes(p_shop, it->>'key', (it->>'minutes')::int);
  end loop;
end $$;

revoke all on function desk_boot(uuid), shop_services_configure_batch(uuid, jsonb), shop_service_minutes_batch(uuid, jsonb)
  from public, anon;
grant execute on function desk_boot(uuid), shop_services_configure_batch(uuid, jsonb), shop_service_minutes_batch(uuid, jsonb)
  to authenticated;
