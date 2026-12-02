-- Phase 11 (R18.6, R18.8, R18.10): moving weighted-average cost, shipping spread into item cost,
-- idempotent purchase receipts, stock counts approved by the owner, and a stock valuation report.
-- Old purchases, receipts and stock moves are not rewritten.

-- ------------------------------------------------------------------ weighted-average cost
alter table shop_items add column avg_cost numeric(14, 4) check (avg_cost is null or avg_cost between 0 and 100000);
update shop_items set avg_cost = cost where cost is not null and avg_cost is null;

alter table acc_purchases
  add column shipping numeric(12, 2) not null default 0 check (shipping between 0 and 1000000),
  add column request uuid;
create unique index acc_purchases_request on acc_purchases(shop_id, request) where request is not null;

alter table stock_moves drop constraint stock_moves_reason_check;
alter table stock_moves add constraint stock_moves_reason_check
  check (reason in ('restock', 'adjust', 'sale', 'void', 'purchase', 'purchase_void', 'return', 'damage', 'loss', 'count'));

-- Live version from 20261212000200_catalog_packs_and_stock_entries.sql, plus avg_cost for the owner.
create or replace function item_json(i shop_items, p_owner boolean) returns jsonb language sql stable as $$
  select jsonb_build_object('id', i.id, 'kind', i.kind, 'name', i.name, 'description', i.description, 'category', i.category,
    'photo_url', i.photo_url, 'cost', case when p_owner then i.cost end, 'price', i.price, 'track_stock', i.track_stock,
    'stock', i.stock, 'low_stock', i.low_stock, 'active', i.active,
    'low', i.track_stock and i.stock <= i.low_stock, 'barcode', i.barcode, 'unit_name', i.unit_name, 'pack_size', i.pack_size,
    'avg_cost', case when p_owner then i.avg_cost end)
$$;

/** Receives a supplier invoice. Shipping is spread over the lines by value (by quantity when every line is free)
    and becomes part of each item's cost. Tracked items get a moving weighted-average cost; the stock on hand
    before the receipt keeps its old cost. Retrying with the same p_request returns the first purchase. */
create function acc_purchase_receive(p_supplier uuid, p_lines jsonb, p_shipping numeric, p_paid numeric, p_account uuid,
                                     p_note text, p_day date, p_request uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare sp acc_suppliers; it jsonb; i shop_items; q int; cost_ numeric; id_ uuid; n int; k int := 0;
  base_total numeric := 0; qty_total bigint := 0; ship numeric := round(coalesce(p_shipping, 0), 2); ship_left numeric;
  share numeric; landed numeric; unit numeric; old_qty bigint; old_avg numeric; new_avg numeric;
  clean jsonb := '[]'::jsonb; tot numeric := 0;
begin
  select * into sp from acc_suppliers where id = p_supplier;
  if sp.id is null then raise exception 'المورد ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(sp.shop_id);
  perform require_tier(sp.shop_id, 2);
  if p_request is not null then
    perform 1 from shops where id = sp.shop_id for update;
    select id into id_ from acc_purchases where shop_id = sp.shop_id and request = p_request;
    if id_ is not null then return id_; end if;
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'ضيف الأصناف.' using errcode = 'P0001'; end if;
  n := jsonb_array_length(p_lines);
  if n > 50 then raise exception 'أصناف كتير.' using errcode = 'P0001'; end if;
  if ship < 0 or ship > 1000000 then raise exception 'مصاريف الشحن مش مظبوطة.' using errcode = 'P0001'; end if;
  for it in select * from jsonb_array_elements(p_lines) loop
    q := (it->>'qty')::int; cost_ := (it->>'cost')::numeric;
    if q is null or q not between 1 and 100000 then raise exception 'الكمية مش مظبوطة.' using errcode = 'P0001'; end if;
    if cost_ is null or cost_ < 0 or cost_ > 100000 then raise exception 'التكلفة مش مظبوطة.' using errcode = 'P0001'; end if;
    base_total := base_total + q * cost_; qty_total := qty_total + q;
  end loop;
  insert into acc_purchases (shop_id, supplier_id, day, lines, total, note, created_by, shipping, request)
  values (sp.shop_id, sp.id, coalesce(p_day, (now() at time zone 'Africa/Cairo')::date), '[]'::jsonb, 0,
          left(trim(coalesce(p_note, '')), 200), auth.uid(), ship, p_request)
  returning id into id_;
  ship_left := ship;
  for it in select * from jsonb_array_elements(p_lines) loop
    k := k + 1;
    q := (it->>'qty')::int; cost_ := (it->>'cost')::numeric;
    -- The last line takes what rounding left, so the shares add up to the shipping exactly.
    share := case when k = n then ship_left
                  when base_total > 0 then round(ship * q * cost_ / base_total, 2)
                  else round(ship * q / qty_total, 2) end;
    ship_left := ship_left - share;
    landed := round(q * cost_, 2) + share;
    unit := round(landed / q, 4);
    select * into i from shop_items where id = (it->>'item_id')::uuid and shop_id = sp.shop_id for update;
    if i.id is null then raise exception 'صنف مش معروف.' using errcode = 'P0001'; end if;
    if unit > 100000 then raise exception 'التكلفة مش مظبوطة.' using errcode = 'P0001'; end if;
    if i.track_stock then
      old_qty := greatest(i.stock, 0);
      old_avg := coalesce(i.avg_cost, i.cost, unit);
      new_avg := round((old_qty * old_avg + q * unit) / (old_qty + q), 4);
      update shop_items set stock = stock + q, avg_cost = new_avg, cost = least(round(new_avg), 100000)::int
        where id = i.id returning * into i;
      insert into stock_moves (shop_id, item_id, delta, reason, note, stock_after, created_by)
      values (sp.shop_id, i.id, q, 'purchase', left('شراء من ' || sp.name, 100), i.stock, auth.uid());
    else
      update shop_items set avg_cost = unit, cost = least(round(unit), 100000)::int where id = i.id;
    end if;
    clean := clean || jsonb_build_array(jsonb_build_object('item_id', i.id, 'name', i.name, 'qty', q, 'cost', cost_,
      'total', round(q * cost_, 2), 'shipping', share, 'unit_cost', unit));
    tot := tot + round(q * cost_, 2);
  end loop;
  update acc_purchases set lines = clean, total = tot + ship where id = id_;
  if coalesce(p_paid, 0) > 0 then perform acc_supplier_pay(sp.id, least(p_paid, tot + ship), p_account, 'دفعة مع الفاتورة'); end if;
  return id_;
end $$;

-- The old entry point keeps its signature and now uses the same costing (no shipping, no retry key).
create or replace function acc_purchase_add(p_supplier uuid, p_lines jsonb, p_paid numeric default 0, p_account uuid default null,
                                            p_note text default '', p_day date default null) returns uuid
language sql security definer set search_path = public as $$
  select acc_purchase_receive(p_supplier, p_lines, 0, p_paid, p_account, p_note, p_day, null)
$$;

/** Voids a purchase: its stock goes back out (if still on the shelf) and the average cost is unwound
    with the unit cost the purchase brought in. Live version from 20261212000000_accounting.sql plus the cost. */
create or replace function acc_purchase_void(p_purchase uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p acc_purchases; l jsonb; i shop_items; q int; unit numeric; left_qty int; new_avg numeric;
begin
  select * into p from acc_purchases where id = p_purchase for update;
  if p.id is null then raise exception 'مش موجودة.' using errcode = 'P0001'; end if;
  perform require_owner(p.shop_id);
  if p.voided_at is not null then return; end if;
  for l in select * from jsonb_array_elements(p.lines) loop
    select * into i from shop_items where id = (l->>'item_id')::uuid for update;
    if i.id is not null and i.track_stock then
      q := (l->>'qty')::int;
      if i.stock < q then raise exception 'مينفعش: «%» فاضل منه % بس.', i.name, i.stock using errcode = 'P0001'; end if;
      unit := coalesce((l->>'unit_cost')::numeric, (l->>'cost')::numeric, 0);
      left_qty := i.stock - q;
      new_avg := case when left_qty > 0 and i.avg_cost is not null
                      then least(greatest(round((i.stock * i.avg_cost - q * unit) / left_qty, 4), 0), 100000)
                      else i.avg_cost end;
      update shop_items set stock = left_qty, avg_cost = new_avg,
        cost = case when new_avg is null then cost else round(new_avg)::int end
        where id = i.id returning * into i;
      insert into stock_moves (shop_id, item_id, delta, reason, note, stock_after, created_by)
      values (p.shop_id, i.id, -q, 'purchase_void', 'فاتورة شراء اتلغت', i.stock, auth.uid());
    end if;
  end loop;
  update acc_purchases set voided_at = now(), voided_by = auth.uid() where id = p.id;
end $$;

/** Stock value at weighted-average cost, for the owner. */
create function inventory_valuation(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  return (select jsonb_build_object(
    'items', coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'kind', i.kind, 'unit_name', i.unit_name,
        'stock', i.stock, 'avg_cost', coalesce(i.avg_cost, i.cost), 'price', i.price,
        'value', round(i.stock * coalesce(i.avg_cost, i.cost, 0), 2), 'low', i.stock <= i.low_stock,
        'no_cost', i.avg_cost is null and i.cost is null)
      order by i.stock * coalesce(i.avg_cost, i.cost, 0) desc, i.name), '[]'::jsonb),
    'total_value', coalesce(round(sum(i.stock * coalesce(i.avg_cost, i.cost, 0)), 2), 0),
    'retail_value', coalesce(sum(i.stock::bigint * i.price), 0),
    'units', coalesce(sum(i.stock), 0),
    'low_count', count(*) filter (where i.stock <= i.low_stock),
    'no_cost_count', count(*) filter (where i.avg_cost is null and i.cost is null))
  from shop_items i where i.shop_id = p_shop and i.track_stock and i.active);
end $$;

-- ------------------------------------------------------------------ stock counts (جرد)
create table stock_counts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'submitted', 'approved', 'cancelled')),
  note text not null default '' check (length(note) <= 200),
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  submitted_by uuid references profiles (id),
  submitted_at timestamptz,
  decided_by uuid references profiles (id),
  decided_at timestamptz
);
-- At most one count in progress per shop.
create unique index stock_counts_one_live on stock_counts(shop_id) where status in ('open', 'submitted');
create index stock_counts_shop on stock_counts(shop_id, created_at desc);
alter table stock_counts enable row level security;

create table stock_count_lines (
  count_id uuid not null references stock_counts (id) on delete cascade,
  item_id uuid not null references shop_items (id) on delete cascade,
  expected int not null check (expected >= 0),
  counted int check (counted is null or counted between 0 and 1000000),
  applied int,
  counted_by uuid references profiles (id),
  counted_at timestamptz,
  primary key (count_id, item_id)
);
alter table stock_count_lines enable row level security;

create function stock_count_json(c stock_counts) returns jsonb language sql stable set search_path = public as $$
  select to_jsonb(c) || jsonb_build_object(
    'lines', coalesce((select jsonb_agg(jsonb_build_object('item_id', l.item_id, 'name', i.name, 'unit_name', i.unit_name,
        'barcode', i.barcode, 'expected', l.expected, 'counted', l.counted, 'applied', l.applied, 'stock', i.stock)
      order by i.name) from stock_count_lines l join shop_items i on i.id = l.item_id where l.count_id = c.id), '[]'::jsonb),
    'counted_lines', (select count(*) from stock_count_lines where count_id = c.id and counted is not null),
    'diff_lines', (select count(*) from stock_count_lines where count_id = c.id and counted is not null and counted <> expected))
$$;

/** Starts a count: snapshots every active tracked item's stock. Staff may count; only the owner approves. */
create function stock_count_start(p_shop uuid, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare c stock_counts;
begin
  perform require_staff(p_shop);
  perform require_tier(p_shop, 2);
  perform 1 from shops where id = p_shop for update;
  select * into c from stock_counts where shop_id = p_shop and status in ('open', 'submitted');
  if found then return stock_count_json(c); end if;
  if not exists (select 1 from shop_items where shop_id = p_shop and track_stock and active) then
    raise exception 'مفيش أصناف متابع مخزونها.' using errcode = 'P0001';
  end if;
  insert into stock_counts (shop_id, note, created_by) values (p_shop, left(trim(coalesce(p_note, '')), 200), auth.uid())
    returning * into c;
  insert into stock_count_lines (count_id, item_id, expected)
    select c.id, id, stock from shop_items where shop_id = p_shop and track_stock and active;
  return stock_count_json(c);
end $$;

/** The count in progress (if any) and the last ten finished ones. */
create function stock_count_get(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  perform require_tier(p_shop, 2);
  return jsonb_build_object(
    'live', (select stock_count_json(c) from stock_counts c where c.shop_id = p_shop and c.status in ('open', 'submitted')),
    'history', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'diff_lines', (select count(*) from stock_count_lines where count_id = c.id and coalesce(applied, 0) <> 0)) order by c.created_at desc)
      from (select * from stock_counts where shop_id = p_shop and status in ('approved', 'cancelled') order by created_at desc limit 10) c), '[]'::jsonb));
end $$;

/** Records what was found on the shelf for one item (null clears it). Only while the count is open. */
create function stock_count_set(p_count uuid, p_item uuid, p_counted int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c stock_counts;
begin
  select * into c from stock_counts where id = p_count;
  if c.id is null then raise exception 'الجرد ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(c.shop_id);
  perform require_tier(c.shop_id, 2);
  select * into c from stock_counts where id = p_count for update;
  if c.status <> 'open' then raise exception 'الجرد ده اتقفل.' using errcode = 'P0001'; end if;
  if p_counted is not null and p_counted not between 0 and 1000000 then raise exception 'العدد مش مظبوط.' using errcode = 'P0001'; end if;
  update stock_count_lines set counted = p_counted, counted_by = auth.uid(), counted_at = now()
    where count_id = p_count and item_id = p_item;
  if not found then raise exception 'الصنف ده مش في الجرد.' using errcode = 'P0001'; end if;
  return stock_count_json(c);
end $$;

/** Staff hand the count to the owner; nothing changes on the shelf until the owner approves. */
create function stock_count_submit(p_count uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c stock_counts;
begin
  select * into c from stock_counts where id = p_count;
  if c.id is null then raise exception 'الجرد ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(c.shop_id);
  perform require_tier(c.shop_id, 2);
  select * into c from stock_counts where id = p_count for update;
  if c.status = 'submitted' then return stock_count_json(c); end if;
  if c.status <> 'open' then raise exception 'الجرد ده اتقفل.' using errcode = 'P0001'; end if;
  if not exists (select 1 from stock_count_lines where count_id = p_count and counted is not null) then
    raise exception 'اعدّ صنف واحد على الأقل.' using errcode = 'P0001';
  end if;
  update stock_counts set status = 'submitted', submitted_by = auth.uid(), submitted_at = now() where id = p_count returning * into c;
  return stock_count_json(c);
end $$;

/** The owner approves (applies the differences) or cancels. The difference found on the shelf
    (counted − snapshot) is applied to today's stock, so sales made during the count are kept. */
create function stock_count_decide(p_count uuid, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c stock_counts; l stock_count_lines; i shop_items; d int;
begin
  select * into c from stock_counts where id = p_count;
  if c.id is null then raise exception 'الجرد ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  perform require_tier(c.shop_id, 2);
  select * into c from stock_counts where id = p_count for update;
  if c.status in ('approved', 'cancelled') then
    if (c.status = 'approved') = coalesce(p_approve, false) then return stock_count_json(c); end if;
    raise exception 'الجرد ده اتقفل.' using errcode = 'P0001';
  end if;
  if not coalesce(p_approve, false) then
    update stock_counts set status = 'cancelled', decided_by = auth.uid(), decided_at = now() where id = p_count returning * into c;
    return stock_count_json(c);
  end if;
  for l in select * from stock_count_lines where count_id = p_count and counted is not null and counted <> expected order by item_id loop
    select * into i from shop_items where id = l.item_id for update;
    if i.id is null or not i.track_stock then continue; end if;
    d := greatest(l.counted - l.expected, -i.stock);
    if d <> 0 then
      update shop_items set stock = stock + d where id = i.id returning * into i;
      insert into stock_moves (shop_id, item_id, delta, reason, note, stock_after, created_by)
      values (c.shop_id, i.id, d, 'count', 'جرد', i.stock, auth.uid());
    end if;
    update stock_count_lines set applied = d where count_id = p_count and item_id = l.item_id;
  end loop;
  update stock_counts set status = 'approved', decided_by = auth.uid(), decided_at = now() where id = p_count returning * into c;
  return stock_count_json(c);
end $$;

do $$
declare f text;
begin
  foreach f in array array['stock_count_json(stock_counts)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  foreach f in array array[
      'acc_purchase_receive(uuid, jsonb, numeric, numeric, uuid, text, date, uuid)',
      'inventory_valuation(uuid)', 'stock_count_start(uuid, text)', 'stock_count_get(uuid)',
      'stock_count_set(uuid, uuid, integer)', 'stock_count_submit(uuid)', 'stock_count_decide(uuid, boolean)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
