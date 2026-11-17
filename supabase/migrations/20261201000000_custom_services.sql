-- Custom services: a shop (or one barber in it) adds something it does that is not in the fixed list.
-- They live in service_catalog with the owning shop (and barber), so booking, prices, durations and
-- reports keep working unchanged. The key carries the name (c<8 hex>:<name>) so old bookings still read
-- well after the service is removed.

alter table service_catalog add column if not exists shop_id uuid references shops (id) on delete cascade;
alter table service_catalog add column if not exists chair_id uuid references chairs (id) on delete cascade;
create index if not exists service_catalog_shop on service_catalog (shop_id) where shop_id is not null;

-- A fixed service: every one unless the shop priced its own list. A custom one: only its own shop, while priced.
create or replace function svc_offered(p_shop uuid, p_key text) returns boolean language sql stable as $$
  select exists (
    select 1 from service_catalog c where c.key = p_key and (
      (c.shop_id is null and (
         not exists (select 1 from shop_services ss join service_catalog g on g.key = ss.key and g.shop_id is null where ss.shop_id = p_shop)
         or exists (select 1 from shop_services ss where ss.shop_id = p_shop and ss.key = p_key)))
      or (c.shop_id = p_shop and exists (select 1 from shop_services ss where ss.shop_id = p_shop and ss.key = p_key))))
$$;

/** Who may change a custom service: the shop owner (or admin), or the barber it belongs to. */
create or replace function can_edit_custom(p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from service_catalog c where c.key = p_key and c.shop_id is not null
                 and (is_shop_owner(c.shop_id) or exists (select 1 from chairs ch where ch.id = c.chair_id and ch.profile_id = auth.uid())))
$$;

create or replace function custom_check(p_name text, p_price int, p_duration int) returns void language plpgsql immutable as $$
begin
  if length(trim(coalesce(p_name, ''))) not between 2 and 40 then raise exception 'اسم الخدمة من 2 لـ 40 حرف.' using errcode = 'P0001'; end if;
  if p_price is null or p_price not between 1 and 10000 then raise exception 'السعر من 1 لـ 10000 جنيه.' using errcode = 'P0001'; end if;
  if p_duration is null or p_duration not between 5 and 240 then raise exception 'المدة من 5 لـ 240 دقيقة.' using errcode = 'P0001'; end if;
end $$;

/**
 * Adds a service that is not in the list. The owner may add it for the whole shop (p_only_me false)
 * or for one barber; a barber adds it for themself only (it is booked with them).
 */
create or replace function custom_service_add(p_chair uuid, p_name text, p_price int, p_duration int, p_only_me boolean default true)
returns text language plpgsql security definer set search_path = public as $$
declare c chairs; k text; nm text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if not can_edit_barber(p_chair) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  perform custom_check(nm, p_price, p_duration);
  if nm ~ '[:]' then raise exception 'اسم الخدمة ميكونش فيه «:».' using errcode = 'P0001'; end if;
  select * into c from chairs where id = p_chair;
  if (select count(*) from service_catalog where shop_id = c.shop_id) >= 30 then raise exception 'أقصى عدد 30 خدمة زيادة.' using errcode = 'P0001'; end if;
  if exists (select 1 from service_catalog where (shop_id = c.shop_id or shop_id is null) and lower(name) = lower(nm)) then
    raise exception 'الخدمة دي موجودة بالفعل.' using errcode = 'P0001';
  end if;
  k := 'c' || substr(md5(gen_random_uuid()::text), 1, 8) || ':' || nm;
  insert into service_catalog (key, name, duration_min, base_price, sort, shop_id, chair_id)
  values (k, nm, p_duration, p_price, 100 + (select count(*) from service_catalog where shop_id = c.shop_id), c.shop_id,
          case when p_only_me or not is_shop_owner(c.shop_id) then p_chair end);
  insert into shop_services (shop_id, key, price) values (c.shop_id, k, p_price);
  return k;
end $$;

create or replace function custom_service_update(p_key text, p_price int, p_duration int) returns void
language plpgsql security definer set search_path = public as $$
declare sc service_catalog;
begin
  if not can_edit_custom(p_key) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into sc from service_catalog where key = p_key;
  perform custom_check(sc.name, p_price, p_duration);
  update service_catalog set duration_min = p_duration, base_price = p_price where key = p_key;
  update shop_services set price = p_price where shop_id = sc.shop_id and key = p_key;
end $$;

/** Removes it from the shop. Past bookings keep the key, which carries the name. */
create or replace function custom_service_delete(p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_edit_custom(p_key) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  delete from shop_services where key = p_key;
  delete from service_catalog where key = p_key;
end $$;

/** Customers: which services are done by one barber only (booking them picks that barber). */
create or replace function shop_custom_services(p_shop uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'chair_id', c.chair_id) order by c.sort), '[]'::jsonb)
  from service_catalog c where c.shop_id = p_shop and svc_offered(p_shop, c.key) and shop_visible(p_shop)
$$;

-- Barber cards: a barber's own extra services show only on them.
create or replace function barber_json(c chairs, bp barber_profiles) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'chair_id', c.id, 'barber', c.barber_name, 'status', c.status, 'role', c.role,
    'bio', coalesce(bp.bio, ''), 'photo_url', bp.photo_url, 'skills', to_jsonb(coalesce(bp.skills, '{}')),
    'experience_years', bp.experience_years, 'days_off', to_jsonb(coalesce(bp.days_off, '{}')),
    'off_today', coalesce(cairo_dow(now()) = any (bp.days_off), false),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', k.key, 'name', k.name, 'custom', k.shop_id is not null) order by k.sort)
                          from service_catalog k
                          where svc_offered(c.shop_id, k.key)
                            and (k.chair_id is null or k.chair_id = c.id)
                            and (k.chair_id = c.id or coalesce(cardinality(bp.services), 0) = 0 or k.key = any (bp.services))), '[]'::jsonb))
$$;

/** The editor: the shop's services this barber can tick, plus the extra services they may change. */
create or replace function barber_profile_get(p_chair uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c chairs; bp barber_profiles;
begin
  if not can_edit_barber(p_chair) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into c from chairs where id = p_chair;
  select * into bp from barber_profiles where chair_id = p_chair;
  return barber_json(c, bp) || jsonb_build_object('active', coalesce(bp.active, true), 'shop_id', c.shop_id,
    'service_keys', to_jsonb(coalesce(bp.services, '{}')),
    'can_shop_wide', is_shop_owner(c.shop_id),
    'shop_services', coalesce((select jsonb_agg(jsonb_build_object('key', k.key, 'name', k.name) order by k.sort)
                               from service_catalog k where svc_offered(c.shop_id, k.key) and k.chair_id is null), '[]'::jsonb),
    'custom', coalesce((select jsonb_agg(jsonb_build_object('key', k.key, 'name', k.name, 'price', ss.price, 'duration_min', k.duration_min,
                                                            'only_me', k.chair_id is not null, 'mine', k.chair_id = p_chair,
                                                            'editable', can_edit_custom(k.key)) order by k.sort)
                        from service_catalog k join shop_services ss on ss.shop_id = c.shop_id and ss.key = k.key
                        where k.shop_id = c.shop_id and (k.chair_id is null or k.chair_id = p_chair)), '[]'::jsonb));
end $$;

/** A barber's own service is booked with that barber; the rest as before. */
create or replace function tickets_barber_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare bp barber_profiles; k text; own uuid;
begin
  if new.source <> 'app' then return new; end if;
  foreach k in array new.services loop
    select chair_id into own from service_catalog where key = k;
    if own is not null and new.preferred_chair_id is distinct from own then
      raise exception 'الخدمة دي بيعملها حلاق معيّن. اختاره في الحجز.' using errcode = 'P0001';
    end if;
  end loop;
  if new.preferred_chair_id is null then return new; end if;
  select * into bp from barber_profiles where chair_id = new.preferred_chair_id;
  if bp.chair_id is null then return new; end if;
  if not bp.active then raise exception 'الحلاق ده مش متاح للحجز دلوقتي.' using errcode = 'P0001'; end if;
  if cairo_dow(coalesce(new.scheduled_at, now())) = any (bp.days_off) then
    raise exception 'الحلاق ده إجازة اليوم ده. اختار يوم تاني أو حلاق تاني.' using errcode = 'P0001';
  end if;
  if cardinality(bp.services) > 0 then
    foreach k in array new.services loop
      if not (k = any (bp.services)) and not exists (select 1 from service_catalog where key = k and chair_id = new.preferred_chair_id) then
        raise exception 'الحلاق ده مش بيعمل الخدمة دي. اختار حلاق تاني.' using errcode = 'P0001';
      end if;
    end loop;
  end if;
  return new;
end $$;

do $$
declare f text;
begin
  foreach f in array array['custom_check(text, integer, integer)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  -- browsers read service_catalog directly in places: the new columns are not secret
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant select on public.service_catalog to anon, authenticated;
  end if;
end $$;
