-- A package is listed and booked as a single shop service, with an itemized description.
create table shop_service_packages (
  key text primary key references service_catalog(key) on delete cascade,
  shop_id uuid not null references shops(id) on delete cascade,
  components text[] not null check (cardinality(components) between 2 and 6)
);
alter table shop_service_packages enable row level security;

create or replace function svc_offered_standard(p_shop uuid, p_key text) returns boolean language sql stable as $$
  select exists (
    select 1 from service_catalog c where c.key = p_key and (
      (c.shop_id is null and (
         not exists (select 1 from shop_services ss join service_catalog g on g.key = ss.key and g.shop_id is null where ss.shop_id = p_shop)
         or exists (select 1 from shop_services ss where ss.shop_id = p_shop and ss.key = p_key and ss.active)))
      or (c.shop_id = p_shop and exists (select 1 from shop_services ss where ss.shop_id = p_shop and ss.key = p_key and ss.active))))
$$;

create or replace function svc_offered(p_shop uuid, p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select svc_offered_standard(p_shop, p_key) and not exists (
    select 1 from shop_service_packages p cross join lateral unnest(p.components) as item(key)
    where p.shop_id = p_shop and p.key = p_key and not svc_offered_standard(p_shop, item.key)
  )
$$;

create function shop_package_save(p_shop uuid, p_key text, p_name text, p_price int, p_components text[], p_active boolean)
returns text language plpgsql security definer set search_path = public as $$
declare s shops; minutes int; result text := p_key; total int; valid int; name_ text := trim(coalesce(p_name, ''));
begin
  perform require_owner(p_shop);
  select * into s from shops where id = p_shop for update;
  if length(name_) not between 2 and 40 or p_price is null or p_price not between 1 and 5000
     or coalesce(cardinality(p_components), 0) not between 2 and 6 then
    raise exception 'اكتب اسم وسعر للباقة واختار من خدمتين لست خدمات.' using errcode = 'P0001';
  end if;
  select count(*)::int, coalesce(sum(c.duration_min), 0)::int, coalesce(sum(svc_price(s, c.key)), 0)::int
  into valid, minutes, total
  from service_catalog c
  where c.key = any(p_components) and c.chair_id is null and svc_offered(p_shop, c.key)
    and not exists (select 1 from shop_service_packages p where p.key = c.key);
  if valid <> cardinality(p_components) then
    raise exception 'اختار خدمات مختلفة وشغالة في المحل.' using errcode = 'P0001';
  end if;
  if minutes > 240 then raise exception 'مدة الباقة أكتر من ٢٤٠ دقيقة.' using errcode = 'P0001'; end if;
  if p_price >= total then raise exception 'خلي سعر الباقة أقل من مجموع أسعار الخدمات.' using errcode = 'P0001'; end if;
  if p_key is null then
    result := shop_service_add(p_shop, name_, p_price, minutes);
    insert into shop_service_packages(key, shop_id, components) values (result, p_shop, p_components);
  else
    update shop_service_packages set components = p_components where key = p_key and shop_id = p_shop;
    if not found then raise exception 'الباقة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
    update service_catalog set name = name_, duration_min = minutes, base_price = p_price where key = p_key and shop_id = p_shop;
  end if;
  insert into shop_services(shop_id, key, price, active) values (p_shop, result, p_price, coalesce(p_active, true))
  on conflict (shop_id, key) do update set price = excluded.price, active = excluded.active;
  return result;
end $$;

create function shop_package_hide(p_shop uuid, p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  perform 1 from shops where id = p_shop for update;
  update shop_services set active = false where shop_id = p_shop and key = p_key
    and exists (select 1 from shop_service_packages p where p.shop_id = p_shop and p.key = p_key);
end $$;

create function shop_packages_list(p_shop uuid, p_manage boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if p_manage then perform require_owner(p_shop);
  elsif not shop_visible(p_shop) then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('key', p.key, 'name', c.name, 'price', svc_price(s, p.key),
      'active', coalesce(ss.active, false), 'components', p.components,
      'saving', greatest(0, (select coalesce(sum(svc_price(s, item)), 0) from unnest(p.components) item) - svc_price(s, p.key)),
      'names', (select coalesce(jsonb_agg(part.name order by seq.n), '[]'::jsonb)
        from unnest(p.components) with ordinality seq(key,n) join service_catalog part on part.key = seq.key))
      order by c.sort, p.key)
    from shop_service_packages p join service_catalog c on c.key = p.key join shops s on s.id = p.shop_id
      left join shop_services ss on ss.shop_id = p.shop_id and ss.key = p.key
    where p.shop_id = p_shop and (p_manage or svc_offered(p_shop, p.key))
  ), '[]'::jsonb);
end $$;

revoke execute on function svc_offered_standard(uuid,text), shop_package_save(uuid,text,text,int,text[],boolean), shop_package_hide(uuid,text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function shop_package_save(uuid,text,text,int,text[],boolean), shop_package_hide(uuid,text) to authenticated;
  end if;
end $$;
