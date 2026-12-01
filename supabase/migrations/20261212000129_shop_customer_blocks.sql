-- A shop stops a customer from booking with it again (owner's master plan R10.12: «تسجيل عدم الحضور وتنبيه التكرار
-- وإمكانية منع الحجز في المحل نفسه»). The no-show count already shows on each request (profiles.no_shows).
--   * shop_customer_blocks: one row per (shop, customer). Only that shop is affected; the customer books elsewhere.
--   * A trigger on tickets refuses a new platform booking (source 'app') from a blocked customer (hint shop_blocked),
--     so book() and every later booking path are covered without copying them.
--   * shop_block_request(request): staff block the customer of a request and reject it if it is still open.
--   * shop_blocked_customers / shop_unblock_customer: the list and the undo.

create table if not exists shop_customer_blocks (
  shop_id uuid not null references shops (id) on delete cascade,
  customer_id uuid not null references profiles (id) on delete cascade,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (shop_id, customer_id)
);
alter table shop_customer_blocks enable row level security;   -- through the functions below only

create or replace function tickets_shop_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.source = 'app' and new.customer_id is not null
     and exists (select 1 from shop_customer_blocks where shop_id = new.shop_id and customer_id = new.customer_id) then
    raise exception 'المحل ده مش بياخد حجوزات منك على احلقلي. جرّب محل تاني قريب.' using errcode = 'P0001', hint = 'shop_blocked';
  end if;
  return new;
end $$;
drop trigger if exists tickets_shop_block on tickets;
create trigger tickets_shop_block before insert on tickets for each row execute function tickets_shop_block();

/** Staff: stop this request's customer from booking here again; an open request is rejected. */
create or replace function shop_block_request(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid; cust uuid;
begin
  select shop_id, customer_id into sid, cust from tickets where group_id = p_request and customer_id is not null limit 1;
  if sid is null then raise exception 'الطلب ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(sid);
  insert into shop_customer_blocks (shop_id, customer_id, created_by) values (sid, cust, auth.uid()) on conflict do nothing;
  if exists (select 1 from tickets where group_id = p_request and status = 'requested') then
    perform shop_respond(p_request, false, '');
  end if;
end $$;

/** Staff: the customers this shop stopped, newest first. */
create or replace function shop_blocked_customers(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((select jsonb_agg(jsonb_build_object('customer_id', b.customer_id, 'name', coalesce(p.full_name, 'زبون'),
                                                       'no_shows', coalesce(p.no_shows, 0), 'at', b.created_at) order by b.created_at desc)
                   from shop_customer_blocks b left join profiles p on p.id = b.customer_id where b.shop_id = p_shop), '[]'::jsonb);
end $$;

/** Staff: let a stopped customer book here again. */
create or replace function shop_unblock_customer(p_shop uuid, p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  delete from shop_customer_blocks where shop_id = p_shop and customer_id = p_customer;
end $$;

do $$
declare f text;
begin
  revoke all on table shop_customer_blocks from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on table shop_customer_blocks from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on table shop_customer_blocks from authenticated; end if;
  revoke all on function tickets_shop_block() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function tickets_shop_block() from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function tickets_shop_block() from authenticated; end if;
  foreach f in array array['shop_block_request(uuid)', 'shop_blocked_customers(uuid)', 'shop_unblock_customer(uuid,uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
