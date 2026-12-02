-- Phase 11 (R18.6, R18.7): purchase orders with partial / full receipt, purchase returns,
-- purchase attachments, and a supplier statement with a running balance.
-- Additive: old purchases, payments and stock moves are not rewritten.

-- ------------------------------------------------------------------ purchase orders
create table acc_purchase_orders (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  supplier_id uuid not null references acc_suppliers (id),
  status text not null default 'ordered' check (status in ('ordered', 'partial', 'received', 'cancelled')),
  lines jsonb not null,                       -- [{item_id, name, qty, cost, received}]
  note text not null default '' check (length(note) <= 200),
  request uuid,
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create unique index acc_purchase_orders_request on acc_purchase_orders(shop_id, request) where request is not null;
create index acc_purchase_orders_supplier on acc_purchase_orders(supplier_id, created_at desc);
alter table acc_purchase_orders enable row level security;
drop trigger if exists acc_purchase_orders_no_delete on acc_purchase_orders;
create trigger acc_purchase_orders_no_delete before delete on acc_purchase_orders for each row execute function acc_no_delete();

alter table acc_purchases
  add column po_id uuid references acc_purchase_orders (id),
  add column attachment_url text check (attachment_url is null or (length(attachment_url) <= 500
    and attachment_url ~ '^https://[a-z0-9.-]+/storage/v1/object/public/shop-photos/'));

/** Places an order with a supplier (nothing changes in stock or money until it is received). */
create function acc_po_create(p_supplier uuid, p_lines jsonb, p_note text, p_request uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare sp acc_suppliers; it jsonb; i shop_items; q int; cost_ numeric; clean jsonb := '[]'::jsonb; id_ uuid;
begin
  select * into sp from acc_suppliers where id = p_supplier;
  if sp.id is null then raise exception 'المورد ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(sp.shop_id);
  perform require_tier(sp.shop_id, 2);
  if p_request is null then raise exception 'رقم العملية مطلوب.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = sp.shop_id for update;
  select id into id_ from acc_purchase_orders where shop_id = sp.shop_id and request = p_request;
  if id_ is not null then return id_; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'ضيف الأصناف.' using errcode = 'P0001'; end if;
  if jsonb_array_length(p_lines) > 50 then raise exception 'أصناف كتير.' using errcode = 'P0001'; end if;
  for it in select * from jsonb_array_elements(p_lines) loop
    q := (it->>'qty')::int; cost_ := (it->>'cost')::numeric;
    if q is null or q not between 1 and 100000 then raise exception 'الكمية مش مظبوطة.' using errcode = 'P0001'; end if;
    if cost_ is null or cost_ < 0 or cost_ > 100000 then raise exception 'التكلفة مش مظبوطة.' using errcode = 'P0001'; end if;
    select * into i from shop_items where id = (it->>'item_id')::uuid and shop_id = sp.shop_id;
    if i.id is null then raise exception 'صنف مش معروف.' using errcode = 'P0001'; end if;
    if exists (select 1 from jsonb_array_elements(clean) c where c->>'item_id' = i.id::text) then
      raise exception 'الصنف «%» متكرر في الطلب.', i.name using errcode = 'P0001';
    end if;
    clean := clean || jsonb_build_array(jsonb_build_object('item_id', i.id, 'name', i.name, 'qty', q, 'cost', cost_, 'received', 0));
  end loop;
  insert into acc_purchase_orders (shop_id, supplier_id, lines, note, request, created_by)
  values (sp.shop_id, sp.id, clean, left(trim(coalesce(p_note, '')), 200), p_request, auth.uid()) returning id into id_;
  return id_;
end $$;

/** Receives some or all of an order: a purchase invoice for what arrived (at the ordered cost, plus shipping),
    and the order moves to partial or received. A retry with the same p_request changes nothing. */
create function acc_po_receive(p_po uuid, p_lines jsonb, p_shipping numeric, p_paid numeric, p_account uuid, p_request uuid) returns uuid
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
    if q > 0 then buy := buy || jsonb_build_array(jsonb_build_object('item_id', l->>'item_id', 'qty', q, 'cost', (l->>'cost')::numeric)); end if;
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

/** Closes an order; what did not arrive is simply not owed. Received parts stay as their purchases. */
create function acc_po_cancel(p_po uuid) returns void
language plpgsql security definer set search_path = public as $$
declare po acc_purchase_orders;
begin
  select * into po from acc_purchase_orders where id = p_po;
  if po.id is null then raise exception 'الطلب ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(po.shop_id);
  select * into po from acc_purchase_orders where id = p_po for update;
  if po.status in ('received', 'cancelled') then return; end if;
  update acc_purchase_orders set status = 'cancelled', closed_at = now() where id = po.id;
end $$;

-- ------------------------------------------------------------------ purchase returns
create table acc_purchase_returns (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  supplier_id uuid not null references acc_suppliers (id),
  purchase_id uuid not null references acc_purchases (id),
  lines jsonb not null,                       -- [{item_id, name, qty, unit_cost, total}]
  total numeric(12, 2) not null check (total >= 0),
  note text not null default '' check (length(note) <= 200),
  request uuid,
  created_by uuid references profiles (id),
  created_at timestamptz not null default now()
);
create unique index acc_purchase_returns_request on acc_purchase_returns(shop_id, request) where request is not null;
create index acc_purchase_returns_purchase on acc_purchase_returns(purchase_id);
create index acc_purchase_returns_supplier on acc_purchase_returns(supplier_id, created_at desc);
alter table acc_purchase_returns enable row level security;
drop trigger if exists acc_purchase_returns_no_delete on acc_purchase_returns;
create trigger acc_purchase_returns_no_delete before delete on acc_purchase_returns for each row execute function acc_no_delete();

alter table stock_moves drop constraint stock_moves_reason_check;
alter table stock_moves add constraint stock_moves_reason_check
  check (reason in ('restock', 'adjust', 'sale', 'void', 'purchase', 'purchase_void', 'return', 'damage', 'loss', 'count', 'purchase_return'));

/** Sends goods back to the supplier: stock goes out at the unit cost the purchase brought in, the average
    cost is unwound, and the supplier owes the shop that amount (lowers what the shop owes). */
create function acc_purchase_return(p_purchase uuid, p_lines jsonb, p_note text, p_request uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare p acc_purchases; l jsonb; i shop_items; q int; bought int; back int; unit numeric; left_qty int; new_avg numeric;
  clean jsonb := '[]'::jsonb; tot numeric := 0; id_ uuid; it jsonb;
begin
  select * into p from acc_purchases where id = p_purchase;
  if p.id is null then raise exception 'فاتورة الشراء دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_owner(p.shop_id);
  perform require_tier(p.shop_id, 2);
  if p_request is null then raise exception 'رقم العملية مطلوب.' using errcode = 'P0001'; end if;
  select * into p from acc_purchases where id = p_purchase for update;
  select id into id_ from acc_purchase_returns where shop_id = p.shop_id and request = p_request;
  if id_ is not null then return id_; end if;
  if p.voided_at is not null then raise exception 'الفاتورة دي ملغية.' using errcode = 'P0001'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'اختار اللي راجع.' using errcode = 'P0001'; end if;
  for it in select * from jsonb_array_elements(p_lines) loop
    if not exists (select 1 from jsonb_array_elements(p.lines) x where x->>'item_id' = it->>'item_id') then
      raise exception 'صنف مش في الفاتورة.' using errcode = 'P0001';
    end if;
  end loop;
  for l in select * from jsonb_array_elements(p.lines) loop
    q := coalesce((select sum((x->>'qty')::int) from jsonb_array_elements(p_lines) x where x->>'item_id' = l->>'item_id'), 0);
    if q = 0 then continue; end if;
    bought := coalesce((select sum((x->>'qty')::int) from jsonb_array_elements(p.lines) x where x->>'item_id' = l->>'item_id'), 0);
    back := coalesce((select sum((x->>'qty')::int) from acc_purchase_returns r, jsonb_array_elements(r.lines) x
                      where r.purchase_id = p.id and x->>'item_id' = l->>'item_id'), 0)
          + coalesce((select sum((x->>'qty')::int) from jsonb_array_elements(clean) x where x->>'item_id' = l->>'item_id'), 0);
    if q < 0 or q > bought - back then
      raise exception 'مينفعش ترجّع من «%» أكتر من % .', l->>'name', bought - back using errcode = 'P0001';
    end if;
    unit := coalesce((l->>'unit_cost')::numeric, (l->>'cost')::numeric, 0);
    select * into i from shop_items where id = (l->>'item_id')::uuid for update;
    if i.id is not null and i.track_stock then
      if i.stock < q then raise exception 'مينفعش: «%» فاضل منه % بس.', i.name, i.stock using errcode = 'P0001'; end if;
      left_qty := i.stock - q;
      new_avg := case when left_qty > 0 and i.avg_cost is not null
                      then least(greatest(round((i.stock * i.avg_cost - q * unit) / left_qty, 4), 0), 100000)
                      else i.avg_cost end;
      update shop_items set stock = left_qty, avg_cost = new_avg,
        cost = case when new_avg is null then cost else round(new_avg)::int end
        where id = i.id returning * into i;
      insert into stock_moves (shop_id, item_id, delta, reason, note, stock_after, created_by)
      values (p.shop_id, i.id, -q, 'purchase_return', 'مرتجع للمورد', i.stock, auth.uid());
    end if;
    clean := clean || jsonb_build_array(jsonb_build_object('item_id', l->>'item_id', 'name', l->>'name', 'qty', q,
      'unit_cost', unit, 'total', round(q * unit, 2)));
    tot := tot + round(q * unit, 2);
  end loop;
  insert into acc_purchase_returns (shop_id, supplier_id, purchase_id, lines, total, note, request, created_by)
  values (p.shop_id, p.supplier_id, p.id, clean, tot, left(trim(coalesce(p_note, '')), 200), p_request, auth.uid())
  returning id into id_;
  return id_;
end $$;

/** A purchase with goods already returned can't be voided as a whole (return the rest instead).
    Live version from 20261212000201_inventory_costing_and_counts.sql plus that check. */
create or replace function acc_purchase_void(p_purchase uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p acc_purchases; l jsonb; i shop_items; q int; unit numeric; left_qty int; new_avg numeric;
begin
  select * into p from acc_purchases where id = p_purchase for update;
  if p.id is null then raise exception 'مش موجودة.' using errcode = 'P0001'; end if;
  perform require_owner(p.shop_id);
  if p.voided_at is not null then return; end if;
  if exists (select 1 from acc_purchase_returns where purchase_id = p.id) then
    raise exception 'رجعت أصناف من الفاتورة دي. رجّع الباقي بدل ما تلغيها.' using errcode = 'P0001';
  end if;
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

/** What the shop still owes a supplier: live purchases − returns − live payments.
    Live version from 20261212000000_accounting.sql plus returns. */
create or replace function acc_supplier_due(p_supplier uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select (select coalesce(sum(total), 0) from acc_purchases where supplier_id = p_supplier and voided_at is null)
       - (select coalesce(sum(total), 0) from acc_purchase_returns where supplier_id = p_supplier)
       - (select coalesce(sum(amount), 0) from acc_ledger where ref_id = p_supplier and kind = 'supplier_payment' and voided_at is null)
$$;

/** A photo of the supplier's invoice (uploaded through /api/shop-photo; null removes it). */
create function acc_purchase_attach(p_purchase uuid, p_url text) returns void
language plpgsql security definer set search_path = public as $$
declare p acc_purchases;
begin
  select * into p from acc_purchases where id = p_purchase;
  if p.id is null then raise exception 'فاتورة الشراء دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_owner(p.shop_id);
  if p_url is not null and (length(p_url) > 500 or p_url !~ '^https://[a-z0-9.-]+/storage/v1/object/public/shop-photos/') then
    raise exception 'ارفع صورة الفاتورة الأول.' using errcode = 'P0001';
  end if;
  update acc_purchases set attachment_url = p_url where id = p.id;
end $$;

/** Supplier statement between two days: opening balance, every purchase / return / payment with a running
    balance, and the closing balance (positive = the shop owes the supplier). */
create function acc_supplier_statement(p_supplier uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sp acc_suppliers; opening numeric; rows_ jsonb;
begin
  select * into sp from acc_suppliers where id = p_supplier;
  if sp.id is null then raise exception 'المورد ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(sp.shop_id);
  perform require_tier(sp.shop_id, 2);
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 3660 then raise exception 'راجع الفترة.' using errcode = 'P0001'; end if;
  with m as (
    select day, created_at at_, 'purchase' kind, id, total amount, note from acc_purchases
      where supplier_id = sp.id and voided_at is null
    union all
    select (created_at at time zone 'Africa/Cairo')::date, created_at, 'return', id, -total, note from acc_purchase_returns
      where supplier_id = sp.id
    union all
    select (at at time zone 'Africa/Cairo')::date, at, 'payment', id, -amount, note from acc_ledger
      where ref_id = sp.id and kind = 'supplier_payment' and voided_at is null
  )
  select coalesce(sum(amount) filter (where day < p_from), 0),
         coalesce(jsonb_agg(jsonb_build_object('day', day, 'kind', kind, 'id', id, 'amount', amount, 'note', note) order by day, at_)
           filter (where day between p_from and p_to), '[]'::jsonb)
    into opening, rows_
    from m;
  return jsonb_build_object('supplier', jsonb_build_object('id', sp.id, 'name', sp.name, 'phone', sp.phone),
    'from', p_from, 'to', p_to, 'opening', opening,
    'rows', (select coalesce(jsonb_agg(t.r || jsonb_build_object('balance', t.bal) order by t.o), '[]'::jsonb)
             from (select r, o, opening + sum((r->>'amount')::numeric) over (order by o) bal
                   from jsonb_array_elements(rows_) with ordinality x(r, o)) t),
    'closing', opening + coalesce((select sum((r->>'amount')::numeric) from jsonb_array_elements(rows_) r), 0));
end $$;

/** Live version from 20261212000000_accounting.sql plus open orders and returns. */
create or replace function acc_suppliers_list(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  return coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object('due', acc_supplier_due(s.id),
      'purchases', coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object('returned',
            coalesce((select sum(total) from acc_purchase_returns r where r.purchase_id = p.id), 0))
          order by p.day desc, p.created_at desc) from (select * from acc_purchases where supplier_id = s.id order by day desc limit 20) p), '[]'::jsonb),
      'payments', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'amount', l.amount, 'note', l.note, 'voided_at', l.voided_at) order by l.at desc)
                            from (select * from acc_ledger where ref_id = s.id and kind = 'supplier_payment' order by at desc limit 20) l), '[]'::jsonb),
      'orders', coalesce((select jsonb_agg(to_jsonb(o) order by o.created_at desc)
                          from (select * from acc_purchase_orders where supplier_id = s.id order by status in ('received', 'cancelled'), created_at desc limit 20) o), '[]'::jsonb),
      'returns', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc)
                           from (select * from acc_purchase_returns where supplier_id = s.id order by created_at desc limit 20) r), '[]'::jsonb))
    order by s.active desc, s.name) from acc_suppliers s where s.shop_id = p_shop), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array[
      'acc_po_create(uuid, jsonb, text, uuid)', 'acc_po_receive(uuid, jsonb, numeric, numeric, uuid, uuid)', 'acc_po_cancel(uuid)',
      'acc_purchase_return(uuid, jsonb, text, uuid)', 'acc_purchase_attach(uuid, text)', 'acc_supplier_statement(uuid, date, date)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
