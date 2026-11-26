-- Short shop registration keeps the legacy RPC available while clients update.
alter table shops add column contact_phone text
  check (contact_phone is null or contact_phone ~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$');
alter table shops add column explicit_services boolean not null default false;
alter table shops add column setup_dismissed boolean not null default false;
alter table shop_services add column display_name text check (length(display_name) between 2 and 40);

create function register_owner(p_name text, p_phone text, p_shop_name text, p_area text,
                               p_lat double precision, p_lng double precision) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if coalesce(p_phone, '') !~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$' then
    raise exception 'اكتب رقم تواصل صحيح.' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'حدد مكان المحل على الخريطة.' using errcode = 'P0001';
  end if;
  if length(trim(coalesce(p_shop_name, ''))) not between 2 and 80 then
    raise exception 'اكتب اسم المحل من ٢ لـ ٨٠ حرف.' using errcode = 'P0001';
  end if;
  -- The shop contact can differ from the number verified for the account.
  sid := register_owner(p_name, '', p_shop_name, left(trim(coalesce(p_area, '')), 200),
                        p_lat, p_lng, '', array[p_name], '{}'::jsonb);
  update shops set contact_phone = p_phone, explicit_services = true where id = sid;
  return sid;
end $$;

create function shop_setup_get(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops;
begin
  perform require_owner(p_shop);
  select * into s from shops where id = p_shop;
  return jsonb_build_object(
    'dismissed', s.setup_dismissed,
    'photos', coalesce(cardinality(s.photos), 0) > 0,
    'services', exists (select 1 from shop_services where shop_id = p_shop and active and price > 0),
    'hours', exists (select 1 from shop_hours where shop_id = p_shop),
    'breaks', exists (select 1 from shop_breaks where shop_id = p_shop),
    'team', (select count(*) > 1 from chairs where shop_id = p_shop),
    'profile', exists (select 1 from barber_profiles bp join chairs c on c.id = bp.chair_id
      where c.shop_id = p_shop and c.position = 0 and bp.photo_url is not null and trim(coalesce(bp.bio, '')) <> '')
  );
end $$;

create function shop_setup_dismiss(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  update shops set setup_dismissed = true where id = p_shop;
end $$;

create function shop_service_configure(p_shop uuid, p_key text, p_name text, p_price int, p_active boolean,
                                        p_description text, p_photo text, p_duration int) returns void
language plpgsql security definer set search_path = public as $$
declare nm text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); sc service_catalog;
begin
  perform require_owner(p_shop);
  perform custom_check(nm, p_price, p_duration);
  perform 1 from shops where id = p_shop for update;
  select * into sc from service_catalog where key = p_key;
  if exists (
    select 1 from service_catalog c left join shop_services ss on ss.shop_id = p_shop and ss.key = c.key
    where c.key <> p_key and svc_offered(p_shop, c.key) and lower(coalesce(ss.display_name, c.name)) = lower(nm)
  ) then raise exception 'الخدمة دي موجودة بالفعل.' using errcode = 'P0001'; end if;
  perform shop_service_save(p_shop, p_key, p_price, p_active, p_description, p_photo,
                            case when sc.shop_id is not null then p_duration end);
  perform shop_service_minutes(p_shop, p_key, p_duration);
  update shop_services set display_name = nullif(nm, sc.name) where shop_id = p_shop and key = p_key;
end $$;

create function shop_service_remove(p_shop uuid, p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare s shops; c service_catalog;
begin
  perform require_owner(p_shop);
  select * into s from shops where id = p_shop for update;
  select * into c from service_catalog where key = p_key;
  if c.key is null or (c.shop_id is not null and c.shop_id <> p_shop) or not svc_offered(p_shop, p_key) then return; end if;
  -- Keep the service's key, price and duration available to tickets already booked.
  if not exists (select 1 from shop_services where shop_id = p_shop and key = p_key) then
    perform shop_service_save(p_shop, p_key, svc_price(s, p_key), false);
  else
    update shop_services set active = false where shop_id = p_shop and key = p_key;
  end if;
end $$;

revoke all on function register_owner(text, text, text, text, double precision, double precision),
  shop_setup_get(uuid), shop_setup_dismiss(uuid), shop_service_configure(uuid, text, text, int, boolean, text, text, int),
  shop_service_remove(uuid, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function register_owner(text, text, text, text, double precision, double precision),
      shop_setup_get(uuid), shop_setup_dismiss(uuid), shop_service_configure(uuid, text, text, int, boolean, text, text, int),
      shop_service_remove(uuid, text) to authenticated;
  end if;
end $$;


create or replace function svc_offered(p_shop uuid, p_key text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from service_catalog c where c.key = p_key and (
      (c.shop_id is null and (
         not coalesce((select explicit_services from shops where id = p_shop), false)
         and not exists (select 1 from shop_services ss join service_catalog g on g.key = ss.key and g.shop_id is null where ss.shop_id = p_shop)
         or exists (select 1 from shop_services ss where ss.shop_id = p_shop and ss.key = p_key and ss.active)))
      or (c.shop_id = p_shop and exists (select 1 from shop_services ss where ss.shop_id = p_shop and ss.key = p_key and ss.active))))
$$;

create or replace function shop_service_list(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; own_list boolean;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  own_list := s.explicit_services or exists (select 1 from shop_services ss join service_catalog g on g.key = ss.key and g.shop_id is null where ss.shop_id = p_shop);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'key', c.key, 'name', coalesce(ss.display_name, c.name), 'duration_min', svc_minutes(p_shop, c.key), 'price', svc_price(s, c.key),
      'custom', c.shop_id is not null, 'chair_id', c.chair_id,
      'listed', ss.key is not null or (c.shop_id is null and not own_list),
      'active', coalesce(ss.active, c.shop_id is null and not own_list),
      'offered', svc_offered(p_shop, c.key),
      'description', coalesce(ss.description, ''), 'photo_url', ss.photo_url) order by c.sort)
    from service_catalog c left join shop_services ss on ss.shop_id = p_shop and ss.key = c.key
    where c.shop_id is null or c.shop_id = p_shop), '[]'::jsonb);
end $$;

create or replace function shop_service_save(p_shop uuid, p_key text, p_price int, p_active boolean default true,
                                             p_description text default '', p_photo text default null, p_duration int default null)
returns void language plpgsql security definer set search_path = public as $$
declare sc service_catalog; s shops;
begin
  perform require_owner(p_shop);
  select * into sc from service_catalog where key = p_key;
  if sc.key is null or (sc.shop_id is not null and sc.shop_id <> p_shop) then raise exception 'خدمة مش معروفة.' using errcode = 'P0001'; end if;
  if p_price is null or p_price not between 1 and 10000 then raise exception 'السعر من 1 لـ 10000 جنيه.' using errcode = 'P0001'; end if;
  if length(coalesce(p_description, '')) > 200 then raise exception 'الوصف أقصاه 200 حرف.' using errcode = 'P0001'; end if;
  if not photo_ok(p_photo) then raise exception 'الصورة مش مظبوطة.' using errcode = 'P0001'; end if;
  select * into s from shops where id = p_shop for update;
  -- the first fixed service the shop lists turns on «own list»: copy the rest so nothing disappears
  if sc.shop_id is null and not s.explicit_services and not exists (select 1 from shop_services ss join service_catalog g on g.key = ss.key and g.shop_id is null where ss.shop_id = p_shop) then
    insert into shop_services (shop_id, key, price)
    select p_shop, g.key, svc_price(s, g.key) from service_catalog g where g.shop_id is null
    on conflict (shop_id, key) do nothing;
  end if;
  insert into shop_services (shop_id, key, price, active, description, photo_url)
  values (p_shop, p_key, p_price, coalesce(p_active, true), trim(coalesce(p_description, '')), p_photo)
  on conflict (shop_id, key) do update set price = excluded.price, active = excluded.active,
    description = excluded.description, photo_url = excluded.photo_url;
  if sc.shop_id is not null and p_duration is not null then
    if p_duration not between 5 and 240 then raise exception 'المدة من 5 لـ 240 دقيقة.' using errcode = 'P0001'; end if;
    update service_catalog set duration_min = p_duration, base_price = p_price where key = p_key;
  end if;
end $$;

create or replace function shop_desk_info(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  return jsonb_build_object(
    'name', s.name, 'area', s.area, 'hours', s.hours, 'offer', s.offer, 'photos', to_jsonb(s.photos),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', coalesce(ss.display_name, c.name), 'duration_min', svc_minutes(s.id, c.key),
                                                              'price', svc_price(s, c.key), 'offered', svc_offered(s.id, c.key)) order by c.sort)
                          from service_catalog c left join shop_services ss on ss.shop_id = p_shop and ss.key = c.key
                          where c.shop_id is null or c.shop_id = p_shop), '[]'::jsonb),
    'barbers', coalesce((select jsonb_agg(ch.barber_name order by ch.position) from chairs ch where ch.shop_id = p_shop), '[]'::jsonb));
end $$;

create or replace function shop_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'hours', s.hours, 'offer', s.offer,
    'photos', to_jsonb(s.photos), 'rating_avg', s.rating_avg, 'rating_count', s.rating_count, 'is_open', s.is_open,
    'grace_minutes', s.grace_minutes, 'loyalty10', s.loyalty10, 'google_place_id', s.google_place_id, 'badge', s.badge,
    'bookable', shop_bookable(s.id), 'mode', shop_mode(s.id), 'home_service', s.home_service, 'chairs_count', (select count(*) from chairs where shop_id = s.id),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', coalesce(ss.display_name, c.name), 'duration_min', svc_minutes(s.id, c.key),
                                                              'price', svc_price(s, c.key)) order by c.sort)
                          from service_catalog c left join shop_services ss on ss.shop_id = s.id and ss.key = c.key
                          where svc_offered(s.id, c.key)), '[]'::jsonb),
    'chairs', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'barber', ch.barber_name, 'status', ch.status) order by ch.position)
                        from chairs ch where ch.shop_id = s.id), '[]'::jsonb),
    -- true when customers can't see this shop yet: the page is the owner's preview
    'preview', not (s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace')),
    'queue_len', s.queue_len, 'free_chairs', s.free_chairs,
    'pay', (select jsonb_build_object('vodafone', p.vodafone is not null, 'instapay', p.instapay is not null, 'card', p.card_pos or p.gateway_ready)
            from shop_pay_settings p where p.shop_id = s.id))
  from shops s
  where s.slug = p_slug and s.deleted_at is null
    and ((s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace')) or is_shop_staff(s.id))
$$;

create or replace function shop_edit(p_shop uuid, p_name text default null, p_area text default null, p_hours text default null,
                                     p_offer text default null, p_prices jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare k text; v int; explicit boolean;
begin
  perform require_owner(p_shop);
  if p_name is not null and length(trim(p_name)) not between 2 and 80 then raise exception 'اسم المحل من 2 لـ 80 حرف.' using errcode = 'P0001'; end if;
  update shops set
    name = coalesce(nullif(trim(p_name), ''), name),
    area = coalesce(left(trim(p_area), 120), area),
    hours = coalesce(left(trim(p_hours), 80), hours),
    offer = case when p_offer is null then offer else nullif(left(trim(p_offer), 120), '') end
  where id = p_shop returning explicit_services into explicit;
  if p_prices is not null then
    for k, v in select key, nullif(value #>> '{}', '')::int from jsonb_each(p_prices) loop
      if not exists (select 1 from service_catalog where key = k) then continue; end if;
      if v is null or v <= 0 then
        if explicit then update shop_services set active = false where shop_id = p_shop and key = k;
        else delete from shop_services where shop_id = p_shop and key = k;
        end if;
      elsif v > 100000 then raise exception 'السعر كبير أوي.' using errcode = 'P0001';
      else insert into shop_services (shop_id, key, price) values (p_shop, k, v) on conflict (shop_id, key) do update set price = v, active = case when explicit then true else shop_services.active end;
      end if;
    end loop;
    if not explicit and not exists (select 1 from shop_services where shop_id = p_shop) then
      raise exception 'لازم خدمة واحدة على الأقل بسعر.' using errcode = 'P0001';
    end if;
  end if;
end $$;
