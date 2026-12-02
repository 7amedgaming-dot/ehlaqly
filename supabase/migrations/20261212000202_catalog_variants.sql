-- Each sellable variant has its own item id, barcode, stock, price and receipt lines.
alter table shop_items add column variant_group text, add column variant text,
  add constraint shop_item_variant_pair check ((variant_group is null) = (variant is null)),
  add constraint shop_item_variant_labels check (length(trim(variant_group)) between 1 and 40 and length(trim(variant)) between 1 and 24);
create unique index shop_item_variant_unique on shop_items(shop_id, kind, lower(variant_group), lower(variant)) where variant is not null;

create or replace function item_json(i shop_items, p_owner boolean) returns jsonb language sql stable as $$
  select jsonb_build_object('id', i.id, 'kind', i.kind, 'name', i.name, 'description', i.description, 'category', i.category,
    'photo_url', i.photo_url, 'cost', case when p_owner then i.cost end, 'price', i.price, 'track_stock', i.track_stock,
    'stock', i.stock, 'low_stock', i.low_stock, 'active', i.active,
    'low', i.track_stock and i.stock <= i.low_stock, 'barcode', i.barcode, 'unit_name', i.unit_name, 'pack_size', i.pack_size,
    'variant_group', i.variant_group, 'variant', i.variant, 'avg_cost', case when p_owner then i.avg_cost end)
$$;

create function shop_catalog_save_variant(p_shop uuid, p_id uuid, p_kind text, p_name text, p_price int,
  p_cost int, p_description text, p_category text, p_photo text, p_track_stock boolean, p_low_stock int,
  p_active boolean, p_opening_stock int, p_barcode text, p_unit text, p_pack int, p_request uuid, p_variant text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  family text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  option_name text := nullif(trim(regexp_replace(coalesce(p_variant, ''), '\s+', ' ', 'g')), '');
  sale_name text := concat_ws(' · ', family, option_name);
  product shop_items;
  saved jsonb;
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  if p_id is null then
    perform 1 from shops where id = p_shop for update;
    select * into product from shop_items where shop_id = p_shop and catalog_request = p_request;
    if found then return item_json(product, true); end if;
  end if;
  if family = '' or length(option_name) > 24 or length(sale_name) > 40 then
    raise exception 'اسم الصنف مع النوع لازم يكون في حدود ٤٠ حرف.';
  end if;
  saved := shop_catalog_save(p_shop,p_id,p_kind,sale_name,p_price,p_cost,p_description,p_category,p_photo,
    p_track_stock,p_low_stock,p_active,p_opening_stock,p_barcode,p_unit,p_pack,p_request);
  begin
    update shop_items set variant_group = case when option_name is not null then family end, variant = option_name
      where id = (saved->>'id')::uuid returning * into product;
  exception when unique_violation then
    raise exception 'النوع ده متسجل للصنف بالفعل.';
  end;
  return item_json(product,true);
end $$;
revoke all on function shop_catalog_save_variant(uuid,uuid,text,text,int,int,text,text,text,boolean,int,boolean,int,text,text,int,uuid,text) from public, anon;
grant execute on function shop_catalog_save_variant(uuid,uuid,text,text,int,int,text,text,text,boolean,int,boolean,int,text,text,int,uuid,text) to authenticated;
