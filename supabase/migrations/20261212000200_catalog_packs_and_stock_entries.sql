-- Stock, prices and existing receipt lines stay in base units.
alter table shop_items
  add column unit_name text not null default 'قطعة' check (length(trim(unit_name)) between 1 and 24),
  add column pack_size integer not null default 1 check (pack_size between 1 and 100000),
  add column catalog_request uuid;
create unique index shop_item_catalog_request on shop_items(shop_id, catalog_request) where catalog_request is not null;

alter table stock_moves add column entry_request uuid;
create unique index stock_move_entry_request on stock_moves(item_id, entry_request) where entry_request is not null;
alter table stock_moves drop constraint stock_moves_reason_check;
alter table stock_moves add constraint stock_moves_reason_check
  check (reason in ('restock', 'adjust', 'sale', 'void', 'purchase', 'purchase_void', 'return', 'damage', 'loss'));

create or replace function item_json(i shop_items, p_owner boolean) returns jsonb language sql stable as $$
  select jsonb_build_object('id', i.id, 'kind', i.kind, 'name', i.name, 'description', i.description, 'category', i.category,
    'photo_url', i.photo_url, 'cost', case when p_owner then i.cost end, 'price', i.price, 'track_stock', i.track_stock,
    'stock', i.stock, 'low_stock', i.low_stock, 'active', i.active,
    'low', i.track_stock and i.stock <= i.low_stock, 'barcode', i.barcode, 'unit_name', i.unit_name, 'pack_size', i.pack_size)
$$;

-- A rejected barcode or unit must also roll back the opening stock and product.
create function shop_catalog_save(p_shop uuid, p_id uuid, p_kind text, p_name text, p_price int,
  p_cost int, p_description text, p_category text, p_photo text, p_track_stock boolean, p_low_stock int,
  p_active boolean, p_opening_stock int, p_barcode text, p_unit text, p_pack int, p_request uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare product shop_items; saved jsonb;
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  if p_id is null then
    if p_request is null then raise exception 'رقم العملية مطلوب.'; end if;
    perform 1 from shops where id = p_shop for update;
    select * into product from shop_items where shop_id = p_shop and catalog_request = p_request;
    if found then return item_json(product, true); end if;
  end if;
  if nullif(trim(p_unit), '') is null or length(trim(p_unit)) > 24 or p_pack is null or p_pack not between 1 and 100000 then
    raise exception 'راجع وحدة البيع وعدد الوحدات في العبوة.';
  end if;
  saved := shop_item_save(p_shop, p_id, p_kind, p_name, p_price, p_cost, p_description, p_category, p_photo,
    p_track_stock, p_low_stock, p_active, p_opening_stock);
  perform shop_item_set_barcode((saved->>'id')::uuid, p_barcode);
  update shop_items set unit_name = trim(p_unit), pack_size = p_pack,
    catalog_request = case when p_id is null then p_request else catalog_request end
    where id = (saved->>'id')::uuid returning * into product;
  return item_json(product, true);
end $$;

-- Count corrections compare the balance seen by the owner with the locked row.
create function shop_stock_entry(p_item uuid, p_action text, p_qty int, p_packs boolean, p_expected_stock int,
  p_expected_pack int, p_request uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare product shop_items; units bigint; change_qty int; move_reason text;
begin
  select * into product from shop_items where id = p_item;
  perform require_owner(product.shop_id);
  perform require_tier(product.shop_id, 2);
  select * into strict product from shop_items where id = p_item for update;
  if p_request is null then raise exception 'رقم العملية مطلوب.'; end if;
  if exists (select 1 from stock_moves where item_id = p_item and entry_request = p_request) then
    return item_json(product, true);
  end if;
  if not product.track_stock then raise exception 'الصنف ده مش متابع مخزونه.'; end if;
  if p_action is null or p_action not in ('restock','out','adjust','damage','loss') or p_qty is null
      or p_qty not between 0 and 100000 or p_packs is null or (p_action <> 'adjust' and p_qty = 0) then
    raise exception 'راجع نوع الحركة والكمية.';
  end if;
  if p_packs and p_expected_pack is distinct from product.pack_size then raise exception 'حجم العبوة اتغيّر. حدّث الصنف.'; end if;
  if p_action = 'adjust' and p_expected_stock is distinct from product.stock then raise exception 'المخزون اتغيّر. راجع العدد الحالي.'; end if;
  units := p_qty::bigint * case when p_packs then product.pack_size else 1 end;
  if units > 100000 then raise exception 'الكمية أكبر من الحد المسموح.'; end if;
  change_qty := case when p_action = 'adjust' then units - product.stock when p_action = 'restock' then units else -units end;
  if product.stock::bigint + change_qty not between 0 and 2147483647 then raise exception 'راجع الكمية المتاحة.'; end if;
  if change_qty = 0 then raise exception 'الكمية زي ما هي.'; end if;
  move_reason := case when p_action = 'out' then 'adjust' else p_action end;
  update shop_items set stock = stock + change_qty where id = p_item returning * into product;
  insert into stock_moves(shop_id,item_id,delta,reason,note,stock_after,created_by,entry_request)
  values(product.shop_id,p_item,change_qty,move_reason,case when p_action = 'out' then 'خرج' else '' end,
    product.stock,auth.uid(),p_request);
  return item_json(product, true);
end $$;

revoke all on function shop_stock_entry(uuid,text,int,boolean,int,int,uuid),
  shop_catalog_save(uuid,uuid,text,text,int,int,text,text,text,boolean,int,boolean,int,text,text,int,uuid) from public, anon;
grant execute on function shop_stock_entry(uuid,text,int,boolean,int,int,uuid),
  shop_catalog_save(uuid,uuid,text,text,int,int,text,text,text,boolean,int,boolean,int,text,text,int,uuid) to authenticated;
