-- U-1.7: a default home-visit price, set once by the owner and filled into every home offer.
alter table shops add column if not exists home_price int check (home_price is null or home_price between 1 and 20000);

create or replace function shop_home_price_set(p_shop uuid, p_price int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if p_price is not null and p_price not between 1 and 20000 then
    raise exception 'سعر الحلاقة في البيت من ١ لـ ٢٠٬٠٠٠ جنيه.' using errcode = 'P0001', hint = 'price_range';
  end if;
  update shops set home_price = p_price where id = p_shop;
end $$;

-- the shop's staff read it to fill the offer
create or replace function shop_home_price_get(p_shop uuid) returns int
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return (select home_price from shops where id = p_shop);
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function shop_home_price_set(uuid, int) from public, anon;
    grant execute on function shop_home_price_set(uuid, int) to authenticated;
    revoke all on function shop_home_price_get(uuid) from public, anon;
    grant execute on function shop_home_price_get(uuid) to authenticated;
  end if;
end $$;
