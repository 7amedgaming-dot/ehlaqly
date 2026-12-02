-- Phase 11 (R18.4 expiry): expiry dates recorded per received batch, and an expiry report.
-- Sales stay as they are: the report assumes the earliest-expiring units leave first (FEFO), so the
-- stock on hand is matched to the latest batches and what is left of older batches has been sold.

create table stock_expiry (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  item_id uuid not null references shop_items (id) on delete cascade,
  purchase_id uuid references acc_purchases (id),
  expires_on date not null,
  qty int not null check (qty between 1 and 100000),
  created_by uuid references profiles (id),
  created_at timestamptz not null default now()
);
create index stock_expiry_item on stock_expiry(item_id, expires_on);
alter table stock_expiry enable row level security;

-- Live version from 20261212000201_inventory_costing_and_counts.sql, plus an optional expires_on per line.
create or replace function acc_purchase_receive(p_supplier uuid, p_lines jsonb, p_shipping numeric, p_paid numeric, p_account uuid,
                                     p_note text, p_day date, p_request uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare sp acc_suppliers; it jsonb; i shop_items; q int; cost_ numeric; id_ uuid; n int; k int := 0;
  base_total numeric := 0; qty_total bigint := 0; ship numeric := round(coalesce(p_shipping, 0), 2); ship_left numeric;
  share numeric; landed numeric; unit numeric; old_qty bigint; old_avg numeric; new_avg numeric;
  clean jsonb := '[]'::jsonb; tot numeric := 0; exp_ date;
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
    if nullif(it->>'expires_on', '') is not null and ((it->>'expires_on')::date < date '2000-01-01' or (it->>'expires_on')::date > date '2100-01-01') then
      raise exception 'تاريخ الصلاحية مش مظبوط.' using errcode = 'P0001';
    end if;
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
      exp_ := nullif(it->>'expires_on', '')::date;
      if exp_ is not null then
        insert into stock_expiry (shop_id, item_id, purchase_id, expires_on, qty, created_by)
        values (sp.shop_id, i.id, id_, exp_, q, auth.uid());
      end if;
    else
      update shop_items set avg_cost = unit, cost = least(round(unit), 100000)::int where id = i.id;
    end if;
    clean := clean || jsonb_build_array(jsonb_build_object('item_id', i.id, 'name', i.name, 'qty', q, 'cost', cost_,
      'total', round(q * cost_, 2), 'shipping', share, 'unit_cost', unit, 'expires_on', nullif(it->>'expires_on', '')));
    tot := tot + round(q * cost_, 2);
  end loop;
  update acc_purchases set lines = clean, total = tot + ship where id = id_;
  if coalesce(p_paid, 0) > 0 then perform acc_supplier_pay(sp.id, least(p_paid, tot + ship), p_account, 'دفعة مع الفاتورة'); end if;
  return id_;
end $$;

-- Live version from 20261212000210_purchase_orders_returns_statement.sql, passing expires_on through.
create or replace function acc_po_receive(p_po uuid, p_lines jsonb, p_shipping numeric, p_paid numeric, p_account uuid, p_request uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare po acc_purchase_orders; it jsonb; l jsonb; q int; buy jsonb := '[]'::jsonb; new_lines jsonb := '[]'::jsonb;
  got int; pid uuid; all_in boolean := true;
begin
  select * into po from acc_purchase_orders where id = p_po;
  if po.id is null then raise exception 'الطلب ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(po.shop_id);
  perform require_tier(po.shop_id, 2);
  if p_request is null then raise exception 'رقم العملية مطلوب.' using errcode = 'P0001'; end if;
  select * into po from acc_purchase_orders where id = p_po for update;
  select id into pid from acc_purchases where shop_id = po.shop_id and request = p_request;
  if pid is not null then return pid; end if;
  if po.status not in ('ordered', 'partial') then raise exception 'الطلب ده اتقفل.' using errcode = 'P0001'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'اكتب اللي وصل.' using errcode = 'P0001'; end if;
  for l in select * from jsonb_array_elements(po.lines) loop
    q := coalesce((select sum((x->>'qty')::int) from jsonb_array_elements(p_lines) x where x->>'item_id' = l->>'item_id'), 0);
    if q < 0 or q > (l->>'qty')::int - (l->>'received')::int then
      raise exception 'الكمية اللي وصلت من «%» أكبر من الباقي في الطلب.', l->>'name' using errcode = 'P0001';
    end if;
    if q > 0 then buy := buy || jsonb_build_array(jsonb_build_object('item_id', l->>'item_id', 'qty', q, 'cost', (l->>'cost')::numeric,
      'expires_on', (select max(nullif(x->>'expires_on', '')) from jsonb_array_elements(p_lines) x where x->>'item_id' = l->>'item_id'))); end if;
    got := (l->>'received')::int + q;
    if got < (l->>'qty')::int then all_in := false; end if;
    new_lines := new_lines || jsonb_build_array(l || jsonb_build_object('received', got));
  end loop;
  for it in select * from jsonb_array_elements(p_lines) loop
    if not exists (select 1 from jsonb_array_elements(po.lines) y where y->>'item_id' = it->>'item_id') then
      raise exception 'صنف مش في الطلب.' using errcode = 'P0001';
    end if;
  end loop;
  if jsonb_array_length(buy) = 0 then raise exception 'اكتب اللي وصل.' using errcode = 'P0001'; end if;
  pid := acc_purchase_receive(po.supplier_id, buy, p_shipping, p_paid, p_account, po.note, null, p_request);
  update acc_purchases set po_id = po.id where id = pid;
  update acc_purchase_orders set lines = new_lines, status = case when all_in then 'received' else 'partial' end,
    closed_at = case when all_in then now() end where id = po.id;
  return pid;
end $$;

/** Records the expiry of units already on the shelf (bought before expiry dates were tracked). */
create function shop_item_add_expiry(p_item uuid, p_expires_on date, p_qty int) returns void
language plpgsql security definer set search_path = public as $$
declare i shop_items;
begin
  select * into i from shop_items where id = p_item;
  if i.id is null then raise exception 'صنف مش معروف.' using errcode = 'P0001'; end if;
  perform require_owner(i.shop_id);
  perform require_tier(i.shop_id, 2);
  if not i.track_stock then raise exception 'الصنف ده مش متابع مخزونه.' using errcode = 'P0001'; end if;
  if p_expires_on is null or p_expires_on < date '2000-01-01' or p_expires_on > date '2100-01-01' then
    raise exception 'تاريخ الصلاحية مش مظبوط.' using errcode = 'P0001';
  end if;
  if p_qty is null or p_qty < 1 or p_qty > greatest(i.stock, 0) then raise exception 'راجع الكمية المتاحة.' using errcode = 'P0001'; end if;
  insert into stock_expiry (shop_id, item_id, expires_on, qty, created_by) values (i.shop_id, i.id, p_expires_on, p_qty, auth.uid());
end $$;

/** Batches still on the shelf that expire within p_days (expired ones included), for staff of the shop.
    Stock on hand is matched to the latest-expiring batches first; the rest of a batch is taken as sold. */
create function inventory_expiry(p_shop uuid, p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare today date := (now() at time zone 'Africa/Cairo')::date;
begin
  perform require_staff(p_shop);
  perform require_tier(p_shop, 2);
  if p_days is null or p_days not between 0 and 3650 then raise exception 'راجع عدد الأيام.' using errcode = 'P0001'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('item_id', b.item_id, 'name', b.name, 'expires_on', b.expires_on,
        'qty', b.on_hand, 'days_left', b.expires_on - today, 'expired', b.expires_on < today) order by b.expires_on, b.name)
    from (
      select e.item_id, i.name, e.expires_on,
             least(e.qty, greatest(i.stock - coalesce(sum(e.qty) over (partition by e.item_id order by e.expires_on desc, e.created_at desc
                                                                       rows between unbounded preceding and 1 preceding), 0), 0)) on_hand
      from stock_expiry e join shop_items i on i.id = e.item_id
      where e.shop_id = p_shop and i.track_stock and i.active
    ) b
    where b.on_hand > 0 and b.expires_on <= today + p_days), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array['shop_item_add_expiry(uuid, date, integer)', 'inventory_expiry(uuid, integer)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
