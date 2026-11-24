-- Shop management + POS (كاشير): services get a description, a photo and an on/off switch; the shop sells
-- products and drinks with stock; one sale RPC writes the invoice (the existing «receipts» table), takes the
-- stock once and is safe to retry; invoices are never deleted (voided instead); a private customer book;
-- the dashboard and the sales report read real invoices only.
-- Like receipts, POS sales are the shop's own book-keeping and are NEVER counted on the احلقلي plan.

-- ============================================================ services: description, photo, active
alter table shop_services add column if not exists description text not null default '' check (length(description) <= 200);
alter table shop_services add column if not exists photo_url text
  check (photo_url is null or photo_url ~ '^https://[a-z0-9.-]+/storage/v1/object/public/shop-photos/');
alter table shop_services add column if not exists active boolean not null default true;

-- A switched-off service is not offered (not bookable, not on the desk) but keeps its price and details.
create or replace function svc_offered(p_shop uuid, p_key text) returns boolean language sql stable as $$
  select exists (
    select 1 from service_catalog c where c.key = p_key and (
      (c.shop_id is null and (
         not exists (select 1 from shop_services ss join service_catalog g on g.key = ss.key and g.shop_id is null where ss.shop_id = p_shop)
         or exists (select 1 from shop_services ss where ss.shop_id = p_shop and ss.key = p_key and ss.active)))
      or (c.shop_id = p_shop and exists (select 1 from shop_services ss where ss.shop_id = p_shop and ss.key = p_key and ss.active))))
$$;

create or replace function photo_ok(p_url text) returns boolean language sql immutable as $$
  select p_url is null or p_url ~ '^https://[a-z0-9.-]+/storage/v1/object/public/shop-photos/'
$$;

/** Every service the shop can manage: the fixed list plus its own, with price, details and state (staff). */
create or replace function shop_service_list(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; own_list boolean;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  own_list := exists (select 1 from shop_services ss join service_catalog g on g.key = ss.key and g.shop_id is null where ss.shop_id = p_shop);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'key', c.key, 'name', c.name, 'duration_min', c.duration_min, 'price', svc_price(s, c.key),
      'custom', c.shop_id is not null, 'chair_id', c.chair_id,
      'listed', ss.key is not null or (c.shop_id is null and not own_list),
      'active', coalesce(ss.active, c.shop_id is null and not own_list),
      'offered', svc_offered(p_shop, c.key),
      'description', coalesce(ss.description, ''), 'photo_url', ss.photo_url) order by c.sort)
    from service_catalog c left join shop_services ss on ss.shop_id = p_shop and ss.key = c.key
    where c.shop_id is null or c.shop_id = p_shop), '[]'::jsonb);
end $$;

/**
 * Owner sets one service: price, short description, photo and on/off. A fixed service not yet on the
 * shop's list is added to it. Minutes: only the shop's own services (fixed ones keep the common time).
 */
create or replace function shop_service_save(p_shop uuid, p_key text, p_price int, p_active boolean default true,
                                             p_description text default '', p_photo text default null, p_duration int default null)
returns void language plpgsql security definer set search_path = public as $$
declare sc service_catalog; s shops;
begin
  perform require_owner(p_shop);
  select * into sc from service_catalog where key = p_key;
  if sc.key is null or (sc.shop_id is not null and sc.shop_id <> p_shop) then raise exception 'خدمة مش معروفة.' using errcode = 'P0001'; end if;
  if p_price is null or p_price not between 1 and 10000 then raise exception 'السعر من 1 لـ 10000 جنيه.' using errcode = 'P0001'; end if;
  if length(coalesce(p_description, '')) > 200 then raise exception 'الوصف أقصاه 200 حرف.' using errcode = 'P0001'; end if;
  if not photo_ok(p_photo) then raise exception 'الصورة مش مظبوطة.' using errcode = 'P0001'; end if;
  select * into s from shops where id = p_shop for update;
  -- the first fixed service the shop lists turns on «own list»: copy the rest so nothing disappears
  if sc.shop_id is null and not exists (select 1 from shop_services ss join service_catalog g on g.key = ss.key and g.shop_id is null where ss.shop_id = p_shop) then
    insert into shop_services (shop_id, key, price)
    select p_shop, g.key, svc_price(s, g.key) from service_catalog g where g.shop_id is null
    on conflict (shop_id, key) do nothing;
  end if;
  insert into shop_services (shop_id, key, price, active, description, photo_url)
  values (p_shop, p_key, p_price, coalesce(p_active, true), trim(coalesce(p_description, '')), p_photo)
  on conflict (shop_id, key) do update set price = excluded.price, active = excluded.active,
    description = excluded.description, photo_url = excluded.photo_url;
  if sc.shop_id is not null and p_duration is not null then
    if p_duration not between 5 and 240 then raise exception 'المدة من 5 لـ 240 دقيقة.' using errcode = 'P0001'; end if;
    update service_catalog set duration_min = p_duration, base_price = p_price where key = p_key;
  end if;
end $$;

/** Owner adds a service for the whole shop (a custom one, like custom_service_add from the owner's chair). */
create or replace function shop_service_add(p_shop uuid, p_name text, p_price int, p_duration int) returns text
language plpgsql security definer set search_path = public as $$
declare ch uuid;
begin
  perform require_owner(p_shop);
  select id into ch from chairs where shop_id = p_shop order by position limit 1;
  if ch is null then raise exception 'مفيش حلاقين في المحل.' using errcode = 'P0001'; end if;
  return custom_service_add(ch, p_name, p_price, p_duration, false);
end $$;

-- ============================================================ products and drinks
create table if not exists shop_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  kind text not null check (kind in ('product', 'drink')),
  name text not null check (length(name) between 2 and 40),
  description text not null default '' check (length(description) <= 200),
  category text not null default '' check (length(category) <= 30),
  photo_url text check (photo_url ~ '^https://[a-z0-9.-]+/storage/v1/object/public/shop-photos/'),
  cost int check (cost is null or cost between 0 and 100000),          -- what the shop paid (owner only)
  price int not null check (price between 0 and 100000),
  track_stock boolean not null default true,
  stock int not null default 0 check (stock >= 0),
  low_stock int not null default 3 check (low_stock between 0 and 10000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists shop_items_shop on shop_items (shop_id, kind);
alter table shop_items enable row level security;   -- read and written only through the functions below

create table if not exists stock_moves (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  item_id uuid not null references shop_items (id) on delete cascade,
  delta int not null check (delta <> 0),
  reason text not null check (reason in ('restock', 'adjust', 'sale', 'void')),
  receipt_id uuid references receipts (id) on delete set null,
  note text not null default '' check (length(note) <= 100),
  stock_after int not null,
  created_by uuid references profiles (id),
  created_at timestamptz not null default now()
);
create index if not exists stock_moves_item on stock_moves (item_id, created_at desc);
alter table stock_moves enable row level security;

create or replace function item_json(i shop_items, p_owner boolean) returns jsonb language sql stable as $$
  select jsonb_build_object('id', i.id, 'kind', i.kind, 'name', i.name, 'description', i.description, 'category', i.category,
    'photo_url', i.photo_url, 'cost', case when p_owner then i.cost end, 'price', i.price, 'track_stock', i.track_stock,
    'stock', i.stock, 'low_stock', i.low_stock, 'active', i.active,
    'low', i.track_stock and i.stock <= i.low_stock)
$$;

/** The shop's products and drinks (staff; the cost is shown to the owner only). */
create or replace function shop_item_list(p_shop uuid, p_kind text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare own boolean := is_shop_owner(p_shop);
begin
  perform require_staff(p_shop);
  return coalesce((select jsonb_agg(item_json(i, own) order by i.active desc, i.category, i.name)
                   from shop_items i where i.shop_id = p_shop and (p_kind is null or i.kind = p_kind)), '[]'::jsonb);
end $$;

/** Owner adds (p_id null) or edits a product / drink. Stock is changed only by stock moves (or the opening stock). */
create or replace function shop_item_save(p_shop uuid, p_id uuid, p_kind text, p_name text, p_price int,
                                          p_cost int default null, p_description text default '', p_category text default '',
                                          p_photo text default null, p_track_stock boolean default true, p_low_stock int default 3,
                                          p_active boolean default true, p_opening_stock int default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i shop_items; nm text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  perform require_owner(p_shop);
  if p_kind not in ('product', 'drink') then raise exception 'النوع مش مظبوط.' using errcode = 'P0001'; end if;
  if length(nm) not between 2 and 40 then raise exception 'الاسم من 2 لـ 40 حرف.' using errcode = 'P0001'; end if;
  if p_price is null or p_price not between 0 and 100000 then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
  if p_cost is not null and p_cost not between 0 and 100000 then raise exception 'التكلفة مش مظبوطة.' using errcode = 'P0001'; end if;
  if length(coalesce(p_description, '')) > 200 then raise exception 'الوصف أقصاه 200 حرف.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_category, ''))) > 30 then raise exception 'التصنيف أقصاه 30 حرف.' using errcode = 'P0001'; end if;
  if not photo_ok(p_photo) then raise exception 'الصورة مش مظبوطة.' using errcode = 'P0001'; end if;
  if coalesce(p_low_stock, 0) not between 0 and 10000 then raise exception 'حد التنبيه مش مظبوط.' using errcode = 'P0001'; end if;
  if p_id is null then
    if (select count(*) from shop_items where shop_id = p_shop) >= 300 then raise exception 'أقصى عدد 300 صنف.' using errcode = 'P0001'; end if;
    if coalesce(p_opening_stock, 0) not between 0 and 100000 then raise exception 'الكمية مش مظبوطة.' using errcode = 'P0001'; end if;
    insert into shop_items (shop_id, kind, name, description, category, photo_url, cost, price, track_stock, low_stock, active)
    values (p_shop, p_kind, nm, trim(coalesce(p_description, '')), trim(coalesce(p_category, '')), p_photo, p_cost, p_price,
            coalesce(p_track_stock, true), coalesce(p_low_stock, 3), coalesce(p_active, true))
    returning * into i;
    if coalesce(p_track_stock, true) and coalesce(p_opening_stock, 0) > 0 then
      update shop_items set stock = p_opening_stock where id = i.id returning * into i;
      insert into stock_moves (shop_id, item_id, delta, reason, note, stock_after, created_by)
      values (p_shop, i.id, p_opening_stock, 'restock', 'أول كمية', p_opening_stock, auth.uid());
    end if;
  else
    update shop_items set kind = p_kind, name = nm, description = trim(coalesce(p_description, '')), category = trim(coalesce(p_category, '')),
      photo_url = p_photo, cost = p_cost, price = p_price, track_stock = coalesce(p_track_stock, true),
      low_stock = coalesce(p_low_stock, 3), active = coalesce(p_active, true)
    where id = p_id and shop_id = p_shop returning * into i;
    if i.id is null then raise exception 'الصنف ده مش في محلك.' using errcode = 'P0001'; end if;
  end if;
  return item_json(i, true);
end $$;

/** Owner adds stock (a delivery) or corrects it (counted the shelf). Never below zero. */
create or replace function shop_item_stock(p_item uuid, p_delta int, p_reason text default 'restock', p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare i shop_items;
begin
  select * into i from shop_items where id = p_item;
  if i.id is null then raise exception 'الصنف ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(i.shop_id);
  if p_reason not in ('restock', 'adjust') then raise exception 'سبب مش مظبوط.' using errcode = 'P0001'; end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100000 then raise exception 'الكمية مش مظبوطة.' using errcode = 'P0001'; end if;
  if not i.track_stock then raise exception 'الصنف ده مش متابع مخزونه.' using errcode = 'P0001'; end if;
  select * into i from shop_items where id = p_item for update;
  if i.stock + p_delta < 0 then raise exception 'المخزون ميبقاش أقل من صفر.' using errcode = 'P0001'; end if;
  update shop_items set stock = stock + p_delta where id = p_item returning * into i;
  insert into stock_moves (shop_id, item_id, delta, reason, note, stock_after, created_by)
  values (i.shop_id, i.id, p_delta, p_reason, left(trim(coalesce(p_note, '')), 100), i.stock, auth.uid());
  return item_json(i, true);
end $$;

/** The last stock moves of one item (staff). */
create or replace function shop_item_moves(p_item uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sid uuid;
begin
  select shop_id into sid from shop_items where id = p_item;
  if sid is null then raise exception 'الصنف ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(sid);
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'delta', m.delta, 'reason', m.reason, 'note', m.note,
                                                       'stock_after', m.stock_after, 'created_at', m.created_at,
                                                       'receipt_no', (select r.no from receipts r where r.id = m.receipt_id))
                                    order by m.created_at desc)
                   from (select * from stock_moves where item_id = p_item order by created_at desc limit 50) m), '[]'::jsonb);
end $$;

-- ============================================================ customers (the shop's own book)
create table if not exists shop_customers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  name text not null default '' check (length(name) <= 60),
  phone text check (phone is null or phone ~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$'),
  notes text not null default '' check (length(notes) <= 500),   -- private to the shop, never shown to the customer
  created_at timestamptz not null default now(),
  check (name <> '' or phone is not null)
);
create unique index if not exists shop_customers_phone on shop_customers (shop_id, phone) where phone is not null;
create index if not exists shop_customers_shop on shop_customers (shop_id, created_at desc);
alter table shop_customers enable row level security;

create or replace function clean_phone(p text) returns text language plpgsql immutable as $$
declare ph text := nullif(regexp_replace(coalesce(p, ''), '[^0-9+]', '', 'g'), '');
begin
  if ph is not null and ph !~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$' then
    raise exception 'رقم الموبايل مش مظبوط (اكتبه 11 رقم أو سيبه فاضي).' using errcode = 'P0001';
  end if;
  return ph;
end $$;

/** Staff adds a customer or edits one (name, phone, private notes). Same phone in the same shop = same customer. */
create or replace function shop_customer_save(p_shop uuid, p_id uuid, p_name text, p_phone text default null, p_notes text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare c shop_customers; ph text := clean_phone(p_phone); nm text := left(trim(coalesce(p_name, '')), 60);
begin
  perform require_staff(p_shop);
  if nm = '' and ph is null then raise exception 'اكتب اسم الزبون أو رقمه.' using errcode = 'P0001'; end if;
  if length(coalesce(p_notes, '')) > 500 then raise exception 'الملاحظات أقصاها 500 حرف.' using errcode = 'P0001'; end if;
  if ph is not null and exists (select 1 from shop_customers where shop_id = p_shop and phone = ph and id is distinct from p_id) then
    raise exception 'الرقم ده متسجل لزبون تاني.' using errcode = 'P0001';
  end if;
  if p_id is null then
    if (select count(*) from shop_customers where shop_id = p_shop) >= 20000 then raise exception 'الدفتر اتملى.' using errcode = 'P0001'; end if;
    insert into shop_customers (shop_id, name, phone, notes) values (p_shop, nm, ph, trim(coalesce(p_notes, ''))) returning * into c;
  else
    update shop_customers set name = nm, phone = ph, notes = trim(coalesce(p_notes, '')) where id = p_id and shop_id = p_shop returning * into c;
    if c.id is null then raise exception 'الزبون ده مش في دفترك.' using errcode = 'P0001'; end if;
  end if;
  return to_jsonb(c);
end $$;

-- ============================================================ invoices: the existing receipts, grown up
alter table receipts add column if not exists customer_id uuid references shop_customers (id) on delete set null;
alter table receipts add column if not exists idem_key text check (idem_key is null or idem_key ~ '^[A-Za-z0-9_-]{8,64}$');
alter table receipts add column if not exists voided_at timestamptz;
alter table receipts add column if not exists voided_by uuid references profiles (id);
alter table receipts add column if not exists void_reason text not null default '' check (length(void_reason) <= 100);
create unique index if not exists receipts_idem on receipts (shop_id, idem_key) where idem_key is not null;
create index if not exists receipts_customer on receipts (customer_id) where customer_id is not null;
-- one live invoice per booking (a voided one frees the booking to be sold again, corrected)
drop index if exists receipts_ticket;
create unique index if not exists receipts_ticket_live on receipts (ticket_id) where ticket_id is not null and voided_at is null;
alter table receipts drop constraint if exists receipts_pay_method_check;
alter table receipts add constraint receipts_pay_method_check
  check (pay_method in ('cash', 'vodafone_cash', 'instapay', 'card', 'wallet', 'other'));
alter table tickets drop constraint if exists tickets_pay_method_check;
alter table tickets add constraint tickets_pay_method_check
  check (pay_method in ('app_wallet', 'vodafone_cash', 'instapay', 'card', 'cash', 'wallet', 'other'));

-- Invoices are kept for ever: no delete while the shop exists (deleting the whole shop still cascades).
create or replace function receipts_no_delete() returns trigger language plpgsql as $$
begin
  if exists (select 1 from shops where id = old.shop_id) then
    raise exception 'الفواتير مبتتمسحش. تقدر تلغيها.' using errcode = 'P0001';
  end if;
  return old;
end $$;
drop trigger if exists receipts_no_delete on receipts;
create trigger receipts_no_delete before delete on receipts for each row execute function receipts_no_delete();

-- Lines of a sale: kind service / product / drink / custom, with qty and line total.
-- Old receipts have lines without kind (services or free lines) and qty 1.

/**
 * The sale (كاشير). One call, one transaction:
 *  • the same p_key twice returns the first invoice (a retry or a double tap never sells twice),
 *  • services are priced from the shop's list, products / drinks from the item and their stock is taken once,
 *  • p_ticket (a booking) closes it as finished and paid; the same booking can't have two live invoices,
 *  • a known customer (p_customer) or a phone links the invoice to the shop's customer book.
 * Never counted on the احلقلي plan.
 */
create or replace function pos_sell(p_shop uuid, p_key text, p_lines jsonb, p_discount int default 0, p_pay text default 'cash',
                                    p_customer uuid default null, p_name text default '', p_phone text default null,
                                    p_source text default null, p_ticket uuid default null, p_barber text default '', p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; r receipts; t tickets; it jsonb; ln jsonb; clean jsonb := '[]'::jsonb; sub int := 0; no_ int; ph text;
        q int; pr int; nm text; k_ text; i shop_items; c shop_customers; src text; cust uuid; tkt_keys text[] := '{}';
begin
  perform require_staff(p_shop);
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{8,64}$' then raise exception 'مفتاح البيع مش مظبوط.' using errcode = 'P0001'; end if;
  select * into r from receipts where shop_id = p_shop and idem_key = p_key;
  if r.id is not null then return to_jsonb(r) || jsonb_build_object('shop_name', (select name from shops where id = p_shop), 'repeat', true); end if;
  select * into s from shops where id = p_shop for update;   -- one sale at a time per shop
  select * into r from receipts where shop_id = p_shop and idem_key = p_key;
  if r.id is not null then return to_jsonb(r) || jsonb_build_object('shop_name', s.name, 'shop_area', s.area, 'repeat', true); end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'السلة فاضية.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lines) > 40 then raise exception 'الفاتورة فيها حاجات كتير.' using errcode = 'P0001'; end if;
  if coalesce(p_pay, 'cash') not in ('cash', 'card', 'wallet', 'vodafone_cash', 'instapay', 'other') then
    raise exception 'طريقة دفع مش مظبوطة.' using errcode = 'P0001';
  end if;

  if p_ticket is not null then
    select * into t from tickets where id = p_ticket and shop_id = p_shop for update;
    if t.id is null then raise exception 'الحجز ده مش في محلك.' using errcode = 'P0001'; end if;
    if exists (select 1 from receipts where ticket_id = p_ticket and voided_at is null) then
      raise exception 'الحجز ده اتعمله فاتورة قبل كده.' using errcode = 'P0001';
    end if;
    if t.status not in ('queued', 'called', 'serving', 'done', 'paid') then
      raise exception 'الحجز ده مش جاهز للحساب.' using errcode = 'P0001';
    end if;
    tkt_keys := t.services;
  end if;

  for it in select * from jsonb_array_elements(p_lines) loop
    k_ := coalesce(it->>'kind', 'service');
    q := coalesce((it->>'qty')::int, 1);
    if q not between 1 and 99 then raise exception 'الكمية من 1 لـ 99.' using errcode = 'P0001'; end if;
    if k_ = 'service' then
      if not exists (select 1 from service_catalog where key = it->>'key' and (shop_id is null or shop_id = p_shop)) then
        raise exception 'خدمة مش معروفة.' using errcode = 'P0001';
      end if;
      if not svc_offered(p_shop, it->>'key') and not ((it->>'key') = any (tkt_keys)) then
        raise exception 'الخدمة دي مش متاحة في المحل.' using errcode = 'P0001';
      end if;
      nm := (select name from service_catalog where key = it->>'key');
      pr := svc_price(s, it->>'key');
      ln := jsonb_build_object('kind', 'service', 'key', it->>'key', 'name', nm, 'price', pr, 'qty', q, 'total', pr * q);
    elsif k_ in ('product', 'drink') then
      select * into i from shop_items where id = (it->>'item_id')::uuid and shop_id = p_shop and kind = k_ for update;
      if i.id is null then raise exception 'صنف مش معروف.' using errcode = 'P0001'; end if;
      if not i.active then raise exception '«%» مش متاح دلوقتي.', i.name using errcode = 'P0001'; end if;
      if i.track_stock then
        if i.stock < q then raise exception 'المخزون مش مكفي: «%» فاضل منه %.', i.name, i.stock using errcode = 'P0001'; end if;
        update shop_items set stock = stock - q where id = i.id returning * into i;
      end if;
      pr := i.price;
      ln := jsonb_build_object('kind', i.kind, 'item_id', i.id, 'name', i.name, 'price', pr, 'qty', q, 'total', pr * q,
                               'stock_after', case when i.track_stock then i.stock end);
    elsif k_ = 'custom' then
      nm := left(nullif(trim(coalesce(it->>'name', '')), ''), 40);
      if nm is null then raise exception 'اكتب اسم الحاجة.' using errcode = 'P0001'; end if;
      pr := (it->>'price')::int;
      if pr is null or pr not between 0 and 100000 then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
      ln := jsonb_build_object('kind', 'custom', 'name', nm, 'price', pr, 'qty', q, 'total', pr * q);
    else
      raise exception 'نوع مش معروف.' using errcode = 'P0001';
    end if;
    clean := clean || jsonb_build_array(ln);
    sub := sub + pr * q;
  end loop;
  if sub > 1000000 then raise exception 'الحساب كبير أوي.' using errcode = 'P0001'; end if;
  if coalesce(p_discount, 0) < 0 or coalesce(p_discount, 0) > sub then raise exception 'الخصم أكبر من الحساب.' using errcode = 'P0001'; end if;

  -- the customer: picked from the book, or found / added by phone
  ph := clean_phone(p_phone);
  if p_customer is not null then
    select * into c from shop_customers where id = p_customer and shop_id = p_shop;
    if c.id is null then raise exception 'الزبون ده مش في دفترك.' using errcode = 'P0001'; end if;
  elsif ph is not null then
    select * into c from shop_customers where shop_id = p_shop and phone = ph;
    if c.id is null then
      insert into shop_customers (shop_id, name, phone) values (p_shop, left(trim(coalesce(p_name, '')), 60), ph) returning * into c;
    end if;
  elsif t.id is not null and coalesce(t.phone, (select phone from profiles where id = t.customer_id)) is not null then
    ph := clean_phone(coalesce(t.phone, (select phone from profiles where id = t.customer_id)));
    select * into c from shop_customers where shop_id = p_shop and phone = ph;
    if c.id is null then insert into shop_customers (shop_id, name, phone) values (p_shop, left(t.name, 60), ph) returning * into c; end if;
  end if;
  cust := c.id;

  src := coalesce(p_source, case when t.id is not null then 'app' when cust is not null then 'regular' else 'street' end);
  if src not in ('street', 'regular', 'app', 'phone', 'home') then raise exception 'اختار الزبون جه منين.' using errcode = 'P0001'; end if;

  update shops set next_receipt_no = next_receipt_no + 1 where id = p_shop returning next_receipt_no - 1 into no_;
  insert into receipts (shop_id, no, ticket_id, barber, customer_name, customer_phone, source, items, discount, total, pay_method,
                        note, created_by, customer_id, idem_key)
  values (p_shop, no_, t.id, left(trim(coalesce(p_barber, '')), 60),
          left(coalesce(nullif(trim(coalesce(p_name, '')), ''), c.name, t.name, ''), 60), coalesce(ph, c.phone),
          src, clean, coalesce(p_discount, 0), sub - coalesce(p_discount, 0), coalesce(p_pay, 'cash'),
          left(trim(coalesce(p_note, '')), 200), auth.uid(), cust, p_key)
  returning * into r;

  insert into stock_moves (shop_id, item_id, delta, reason, receipt_id, stock_after, created_by)
  select p_shop, (l->>'item_id')::uuid, -(l->>'qty')::int, 'sale', r.id, (l->>'stock_after')::int, auth.uid()
  from jsonb_array_elements(clean) l where l->>'stock_after' is not null;

  -- the booking: finished and paid with this invoice
  if t.id is not null then
    if t.status in ('queued', 'called', 'serving') then
      perform shop_close_ticket(t.id, 'done');
    end if;
    update tickets set status = 'paid', finished_at = coalesce(finished_at, now()), paid_total = r.total,
      pay_method = r.pay_method, pay_discount = r.discount
    where id = t.id;
  end if;
  return to_jsonb(r) || jsonb_build_object('shop_name', s.name, 'shop_area', s.area);
end $$;

/** Cancels an invoice written by mistake (staff, same day; owner any day). It stays on record; stock comes back. */
create or replace function pos_void(p_receipt uuid, p_reason text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare r receipts; l jsonb; i shop_items;
begin
  select * into r from receipts where id = p_receipt;
  if r.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_staff(r.shop_id);
  if not is_shop_owner(r.shop_id) and (r.created_at at time zone 'Africa/Cairo')::date <> (now() at time zone 'Africa/Cairo')::date then
    raise exception 'صاحب المحل بس اللي يلغي فاتورة يوم فات.' using errcode = 'P0001';
  end if;
  perform 1 from shops where id = r.shop_id for update;
  select * into r from receipts where id = p_receipt for update;
  if r.voided_at is not null then return to_jsonb(r); end if;
  for l in select * from jsonb_array_elements(r.items) loop
    if l->>'kind' in ('product', 'drink') and l->>'stock_after' is not null then
      update shop_items set stock = stock + (l->>'qty')::int where id = (l->>'item_id')::uuid and track_stock returning * into i;
      if i.id is not null then
        insert into stock_moves (shop_id, item_id, delta, reason, receipt_id, stock_after, created_by)
        values (r.shop_id, i.id, (l->>'qty')::int, 'void', r.id, i.stock, auth.uid());
      end if;
    end if;
  end loop;
  update receipts set voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(coalesce(p_reason, '')), 100)
  where id = p_receipt returning * into r;
  return to_jsonb(r);
end $$;

-- The old «delete» button now cancels (keeps the record).
create or replace function shop_receipt_delete(p_receipt uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform pos_void(p_receipt, 'اتمسحت');
end $$;

/** Invoices between two Cairo days, newest first, with an optional search on name / phone / number (staff). */
create or replace function shop_invoices(p_shop uuid, p_from date, p_to date, p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := trim(coalesce(p_q, ''));
begin
  perform require_staff(p_shop);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
    select * from receipts r
    where r.shop_id = p_shop and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
      and (q = '' or r.customer_name ilike '%' || q || '%' or r.customer_phone like '%' || q || '%' or r.no::text = q)
    order by r.created_at desc limit 300) r), '[]'::jsonb);
end $$;

/** One invoice with the shop's name (staff). */
create or replace function shop_invoice(p_receipt uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r receipts; s shops;
begin
  select * into r from receipts where id = p_receipt;
  if r.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_staff(r.shop_id);
  select * into s from shops where id = r.shop_id;
  return to_jsonb(r) || jsonb_build_object('shop_name', s.name, 'shop_area', s.area);
end $$;

-- ============================================================ customers: search and history
/** Search the book by name or phone (staff). Empty search = the latest customers. */
create or replace function shop_customer_search(p_shop uuid, p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := trim(coalesce(p_q, ''));
begin
  perform require_staff(p_shop);
  return coalesce((select jsonb_agg(x order by x->>'last_at' desc nulls last) from (
    select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone,
      'visits', (select count(*) from receipts r where r.customer_id = c.id and r.voided_at is null),
      'spent', (select coalesce(sum(r.total), 0) from receipts r where r.customer_id = c.id and r.voided_at is null),
      'last_at', (select max(r.created_at) from receipts r where r.customer_id = c.id and r.voided_at is null)) x
    from shop_customers c
    where c.shop_id = p_shop and (q = '' or c.name ilike '%' || q || '%' or c.phone like '%' || regexp_replace(q, '[^0-9+]', '', 'g') || '%')
    order by c.created_at desc limit 50) y), '[]'::jsonb);
end $$;

/** One customer: details, private notes, visits, what they had and how much they spent (staff). */
create or replace function shop_customer_get(p_customer uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c shop_customers;
begin
  select * into c from shop_customers where id = p_customer;
  if c.id is null then raise exception 'الزبون ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(c.shop_id);
  return to_jsonb(c) || jsonb_build_object(
    'visits', (select count(*) from receipts r where r.customer_id = c.id and r.voided_at is null),
    'spent', (select coalesce(sum(r.total), 0) from receipts r where r.customer_id = c.id and r.voided_at is null),
    'top', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'kind', kind, 'n', n) order by n desc) from (
        select l->>'name' as name, coalesce(l->>'kind', 'service') as kind, sum(coalesce((l->>'qty')::int, 1)) n
        from receipts r, jsonb_array_elements(r.items) l
        where r.customer_id = c.id and r.voided_at is null group by 1, 2 order by 3 desc limit 8) x), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
        select * from receipts r where r.customer_id = c.id order by r.created_at desc limit 50) r), '[]'::jsonb));
end $$;

-- ============================================================ dashboard and sales report
create or replace function line_kind(l jsonb) returns text language sql immutable as $$
  select case when l->>'kind' in ('product', 'drink') then l->>'kind' else 'service' end
$$;
create or replace function line_total(l jsonb) returns int language sql immutable as $$
  select coalesce((l->>'total')::int, (l->>'price')::int * coalesce((l->>'qty')::int, 1), 0)
$$;

/**
 * Sales from real invoices (voided ones left out) between two Cairo days (staff).
 * Income per kind is before the discount; «total» is what was paid.
 */
create or replace function shop_sales_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb;
begin
  perform require_staff(p_shop);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  with inv as (
    select r.* from receipts r
    where r.shop_id = p_shop and r.voided_at is null and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
  ), lines as (
    select line_kind(l) as kind, l->>'name' as name, coalesce((l->>'qty')::int, 1) as qty, line_total(l) as amount
    from inv, jsonb_array_elements(inv.items) l
  )
  select jsonb_build_object(
    'invoices', (select count(*) from inv),
    'total', (select coalesce(sum(total), 0) from inv),
    'discount', (select coalesce(sum(discount), 0) from inv),
    'average', (select coalesce(round(avg(total)), 0) from inv),
    'voided', (select count(*) from receipts r where r.shop_id = p_shop and r.voided_at is not null
                 and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
    'by_kind', jsonb_build_object(
       'service', (select coalesce(sum(amount), 0) from lines where kind = 'service'),
       'product', (select coalesce(sum(amount), 0) from lines where kind = 'product'),
       'drink', (select coalesce(sum(amount), 0) from lines where kind = 'drink')),
    'by_pay', coalesce((select jsonb_object_agg(pay_method, jsonb_build_object('n', n, 'amount', a))
                        from (select pay_method, count(*) n, sum(total) a from inv group by 1) x), '{}'::jsonb),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'n', n, 'amount', a) order by d)
                        from (select (created_at at time zone 'Africa/Cairo')::date d, count(*) n, sum(total) a from inv group by 1) x), '[]'::jsonb),
    'top_services', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'n', n, 'amount', a) order by n desc)
                              from (select name, sum(qty) n, sum(amount) a from lines where kind = 'service' group by 1 order by 2 desc limit 5) x), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'kind', kind, 'n', n, 'amount', a) order by n desc)
                              from (select name, kind, sum(qty) n, sum(amount) a from lines where kind in ('product', 'drink') group by 1, 2 order by 3 desc limit 5) x), '[]'::jsonb)
  ) into res;
  return res;
end $$;

/** Today at a glance for the desk (staff): bookings, served, sales by kind, next bookings, free slots, low stock. */
create or replace function shop_dashboard(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Africa/Cairo')::date; sales jsonb;
begin
  perform require_staff(p_shop);
  sales := shop_sales_report(p_shop, d, d);
  return jsonb_build_object(
    'day', d,
    'sales', sales,
    'bookings', (select count(*) from tickets t where t.shop_id = p_shop and t.source = 'app'
                   and t.status in ('booked', 'queued', 'called', 'serving', 'done', 'paid')
                   and (coalesce(t.scheduled_at, t.created_at) at time zone 'Africa/Cairo')::date = d),
    'served', (sales->>'invoices')::int + (select count(*) from tickets t where t.shop_id = p_shop and t.status in ('done', 'paid')
                   and t.finished_at is not null and (t.finished_at at time zone 'Africa/Cairo')::date = d
                   and not exists (select 1 from receipts r where r.ticket_id = t.id and r.voided_at is null)),
    'waiting', (select count(*) from tickets t where t.shop_id = p_shop and t.status in ('queued', 'called')),
    'requests', (select count(*) from tickets t where t.shop_id = p_shop and t.status = 'requested'),
    'upcoming', coalesce((select jsonb_agg(x order by x->>'at') from (
        select jsonb_build_object('id', t.id, 'name', t.name, 'at', coalesce(t.scheduled_at, t.responded_at, t.created_at),
                                  'scheduled', t.scheduled_at is not null, 'status', t.status, 'no', t.no,
                                  'services', to_jsonb(t.services), 'price', t.price) x
        from tickets t where t.shop_id = p_shop and t.status in ('booked', 'queued', 'called', 'serving')
          and (t.scheduled_at is null or t.scheduled_at < (d + 1)::timestamp at time zone 'Africa/Cairo')
        order by coalesce(t.scheduled_at, t.created_at) limit 6) y), '[]'::jsonb),
    -- finished today with no live invoice: ready to open in the POS
    'unbilled', coalesce((select jsonb_agg(x order by x->>'at' desc) from (
        select jsonb_build_object('id', t.id, 'name', t.name, 'at', t.finished_at, 'no', t.no, 'status', t.status,
                                  'phone', coalesce(t.phone, (select p.phone from profiles p where p.id = t.customer_id)),
                                  'services', to_jsonb(t.services), 'price', t.price) x
        from tickets t where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null
          and (t.finished_at at time zone 'Africa/Cairo')::date = d
          and not exists (select 1 from receipts r where r.ticket_id = t.id and r.voided_at is null)
        order by t.finished_at desc limit 10) y), '[]'::jsonb),
    'free_slots', (select coalesce(sum((x->>'free')::int), 0) from jsonb_array_elements(shop_slots(p_shop, d)) x),
    'next_free', (select x->>'at' from jsonb_array_elements(shop_slots(p_shop, d)) x where (x->>'free')::int > 0 order by x->>'at' limit 1),
    'low_stock', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'stock', i.stock, 'kind', i.kind) order by i.stock)
                           from shop_items i where i.shop_id = p_shop and i.active and i.track_stock and i.stock <= i.low_stock), '[]'::jsonb));
end $$;

-- The older report leaves voided invoices out (and keeps counting bookings without a live invoice).
create or replace function shop_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb; owner_ boolean := is_shop_owner(p_shop);
begin
  perform require_staff(p_shop);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  with sales as (
    select (r.created_at at time zone 'Africa/Cairo')::date as day, r.source, r.total as amount, r.items, nullif(r.barber, '') as barber
    from receipts r
    where r.shop_id = p_shop and r.voided_at is null and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
    union all
    select (t.finished_at at time zone 'Africa/Cairo')::date, case when t.source = 'app' then 'app' else 'street' end,
           coalesce(t.paid_total, t.price),
           (select coalesce(jsonb_agg(jsonb_build_object('key', k, 'name', c.name)), '[]'::jsonb)
              from unnest(t.services) k join service_catalog c on c.key = k),
           (select ch.barber_name from chairs ch where ch.id = coalesce(t.chair_id, t.preferred_chair_id))
    from tickets t
    where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null
      and (t.finished_at at time zone 'Africa/Cairo')::date between p_from and p_to
      and not exists (select 1 from receipts r where r.ticket_id = t.id and r.voided_at is null)
  ), exp as (
    select category, sum(amount)::int a from shop_expenses where shop_id = p_shop and day between p_from and p_to group by category
  )
  select jsonb_build_object(
    'customers', (select count(*) from sales),
    'income', (select coalesce(sum(amount), 0) from sales),
    'expenses', case when owner_ then (select coalesce(sum(a), 0) from exp) end,
    'profit', case when owner_ then (select coalesce(sum(amount), 0) from sales) - (select coalesce(sum(a), 0) from exp) end,
    'expense_by_category', case when owner_ then coalesce((select jsonb_object_agg(category, a) from exp), '{}'::jsonb) end,
    'no_shows', (select count(*) from tickets t where t.shop_id = p_shop and t.status = 'no_show'
                   and (coalesce(t.called_at, t.created_at) at time zone 'Africa/Cairo')::date between p_from and p_to),
    'app_bookings', (select count(*) from tickets t where t.shop_id = p_shop and t.source = 'app'
                       and t.status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show')
                       and (t.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
    'by_source', coalesce((select jsonb_object_agg(source, jsonb_build_object('n', n, 'amount', a))
                           from (select source, count(*) n, sum(amount) a from sales group by source) x), '{}'::jsonb),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'n', n, 'amount', a) order by day)
                        from (select day, count(*) n, sum(amount) a from sales group by day) x), '[]'::jsonb),
    'by_barber', coalesce((select jsonb_agg(jsonb_build_object('barber', b, 'n', n, 'amount', a) order by a desc)
                           from (select coalesce(barber, 'من غير اسم') b, count(*) n, sum(amount) a from sales group by 1) x), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'n', n) order by n desc)
                     from (select i->>'name' as name, count(*) n from sales, jsonb_array_elements(items) i
                           group by i->>'name' order by count(*) desc limit 5) x), '[]'::jsonb)
  ) into res;
  return res;
end $$;

-- The old receipt writer: same «live invoice per booking» rule as the POS.
create or replace function receipts_ticket_guard() returns trigger language plpgsql as $$
begin
  if new.ticket_id is not null and exists (select 1 from receipts where ticket_id = new.ticket_id and voided_at is null and id <> new.id) then
    raise exception 'الحجز ده اتعمله فاتورة قبل كده.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists receipts_ticket_guard on receipts;
create trigger receipts_ticket_guard before insert on receipts for each row execute function receipts_ticket_guard();

-- internal helpers: not callable from the browser
do $$
declare f text;
begin
  foreach f in array array['item_json(shop_items, boolean)', 'line_kind(jsonb)', 'line_total(jsonb)', 'clean_phone(text)', 'photo_ok(text)',
                           'receipts_no_delete()', 'receipts_ticket_guard()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
