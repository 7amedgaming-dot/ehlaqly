-- shop public code (Admin 3.0 A3.3)
--
-- Every shop (and every branch: a branch is its own shops row) gets a public number from 1000 next to its uuid.
-- Old shops are numbered in a fixed order (created_at, id). The number never changes and is never handed out
-- again: a sequence does not go back, even after a shop is purged.
-- The browser gets no grant on the column yet: where it is shown is A3.4.

create sequence if not exists shop_code_seq as integer start 1000 minvalue 1000 no cycle;

alter table shops add column if not exists shop_code integer;

do $$
declare r record;
begin
  for r in select id from shops where shop_code is null order by created_at, id loop
    update shops set shop_code = nextval('shop_code_seq') where id = r.id;
  end loop;
end $$;

alter table shops alter column shop_code set not null;
alter sequence shop_code_seq owned by shops.shop_code;
do $$ begin
  alter table shops add constraint shops_shop_code_key unique (shop_code);
exception when duplicate_table or duplicate_object then null;
end $$;

-- The number always comes from the sequence: a code chosen by hand could take one the sequence hands out later.
create or replace function shops_shop_code_fixed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.shop_code := nextval('shop_code_seq');
  elsif new.shop_code is distinct from old.shop_code then
    raise exception 'كود المحل ثابت وما يتغيرش.' using errcode = 'P0001', hint = 'shop_code_fixed';
  end if;
  return new;
end $$;
revoke all on function shops_shop_code_fixed() from public, anon, authenticated;

drop trigger if exists shops_shop_code_fixed on shops;
create trigger shops_shop_code_fixed before insert or update of shop_code on shops
  for each row execute function shops_shop_code_fixed();

revoke all on sequence shop_code_seq from public, anon, authenticated;
