-- Keep the shop's draft offer price as an optional setting.
alter table shops add column home_default_price int check (home_default_price between 1 and 100000);

create function shop_home_price(p_shop uuid) returns int
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return (select home_default_price from shops where id = p_shop);
end $$;

create function shop_home_price_set(p_shop uuid, p_price int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if p_price is not null and p_price not between 1 and 100000 then
    raise exception 'اكتب سعر مظبوط.' using errcode = 'P0001', hint = 'bad_price';
  end if;
  update shops set home_default_price = p_price where id = p_shop;
end $$;

revoke execute on function shop_home_price(uuid), shop_home_price_set(uuid,int) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function shop_home_price(uuid), shop_home_price_set(uuid,int) to authenticated;
  end if;
end $$;
