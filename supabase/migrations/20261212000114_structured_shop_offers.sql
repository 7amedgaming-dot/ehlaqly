-- A shop can publish one dated offer, priced by the database when the booking is made.
create table shop_service_offers (
  shop_id uuid primary key references shops(id) on delete cascade,
  service_key text not null references service_catalog(key) on delete cascade,
  price int not null check (price between 1 and 5000),
  days smallint[] not null check (cardinality(days) between 1 and 7),
  ends_on date not null
);
alter table shop_service_offers enable row level security;

create function shop_service_offer_set(p_shop uuid, p_key text, p_price int, p_days smallint[], p_ends_on date)
returns void language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  perform require_owner(p_shop);
  select * into s from shops where id = p_shop for update;
  if p_key is null then
    delete from shop_service_offers where shop_id = p_shop;
    update shops set offer = null where id = p_shop;
    return;
  end if;
  if not svc_offered(p_shop, p_key) or not exists (select 1 from service_catalog where key = p_key and chair_id is null) then
    raise exception 'اختار خدمة شغالة في المحل.' using errcode = 'P0001';
  end if;
  if p_price is null or p_price not between 1 and 5000 or p_price >= svc_price(s, p_key) then
    raise exception 'سعر العرض لازم يكون أقل من سعر الخدمة.' using errcode = 'P0001', hint = 'bad_price';
  end if;
  if p_ends_on is null or p_ends_on < (now() at time zone 'Africa/Cairo')::date or not isfinite(p_ends_on)
     or coalesce(cardinality(p_days), 0) not between 1 and 7
     or exists (select 1 from unnest(p_days) d where d is null or d not between 0 and 6) then
    raise exception 'اختار أيام العرض وتاريخ نهايته.' using errcode = 'P0001';
  end if;
  insert into shop_service_offers(shop_id, service_key, price, days, ends_on)
  values (p_shop, p_key, p_price, array(select distinct d from unnest(p_days) d order by d), p_ends_on)
  on conflict (shop_id) do update set service_key = excluded.service_key, price = excluded.price, days = excluded.days, ends_on = excluded.ends_on;
  update shops set offer = null where id = p_shop;
end $$;

create function shop_active_offer(p_shop uuid, p_at timestamptz) returns shop_service_offers
language sql stable security definer set search_path = public as $$
  select o.* from shop_service_offers o join shops s on s.id = o.shop_id
  where o.shop_id = p_shop and o.ends_on >= (p_at at time zone 'Africa/Cairo')::date
    and extract(dow from p_at at time zone 'Africa/Cairo')::smallint = any(o.days)
    and o.price < svc_price(s, o.service_key) and svc_offered(p_shop, o.service_key)
$$;

create function shop_service_offer_get(p_shop uuid, p_manage boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o shop_service_offers;
begin
  if p_manage then
    perform require_owner(p_shop);
    select * into o from shop_service_offers where shop_id = p_shop;
  else
    if not shop_visible(p_shop) then return null; end if;
    select * into o from shop_active_offer(p_shop, now());
  end if;
  if o.shop_id is null then return null; end if;
  return to_jsonb(o) - 'shop_id';
end $$;

-- New app booking tickets carry the offered price. Existing tickets keep their booked price.
create function booking_apply_offer() returns trigger
language plpgsql security definer set search_path = public as $$
declare o shop_service_offers; s shops; quantity int;
begin
  if new.status <> 'requested' or cardinality(new.services) = 0 then return new; end if;
  select * into o from shop_active_offer(new.shop_id, now());
  if o.service_key is null or not o.service_key = any(new.services) then return new; end if;
  select count(*)::int into quantity from unnest(new.services) k where k = o.service_key;
  select * into s from shops where id = new.shop_id;
  new.price := new.price - quantity * (svc_price(s, o.service_key) - o.price);
  return new;
end $$;
create trigger booking_apply_offer before insert on tickets for each row execute function booking_apply_offer();

create or replace function shop_set_loyalty(p_shop uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if coalesce(p_on, false) and shop_mode(p_shop) = 'simple' then
    raise exception 'كارت الولاء متاح في الباقات الأعلى.' using errcode = 'P0001';
  end if;
  update shops set loyalty10 = coalesce(p_on, false) where id = p_shop;
end $$;

create or replace function loyalty_free_next(p_shop uuid, p_customer uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select shop_mode(p_shop) <> 'simple' and coalesce((select loyalty10 from shops where id = p_shop), false) and p_customer is not null
         and visits_at(p_shop, p_customer) % 10 = 9
$$;

create or replace function shop_loyalty(p_shop uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when s.loyalty10 and shop_mode(s.id) <> 'simple' then jsonb_build_object('stamps', visits_at(s.id, auth.uid()) % 10,
              'free_next', auth.uid() is not null and visits_at(s.id, auth.uid()) % 10 = 9) end
  from shops s where s.id = p_shop
$$;

revoke execute on function shop_service_offer_set(uuid,text,int,smallint[],date), shop_active_offer(uuid,timestamptz), booking_apply_offer() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function shop_service_offer_set(uuid,text,int,smallint[],date) to authenticated;
  end if;
end $$;
