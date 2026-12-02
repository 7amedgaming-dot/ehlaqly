-- phase 05 (R9.10, R9.15, R9.6)
--
-- R9.10 (the plan wins over the earlier «skip the services» decision, 20261212000104_booking_skip_service):
--   a customer booking needs at least one service per person, and each service a price above 0 and a length.

-- live version: 20261212000152_shop_booking_window.sql; services required and priced (R9.10)
create or replace function book(p_shop uuid, p_members jsonb, p_pref_chair uuid default null,
                                p_mode text default 'walk', p_travel_min int default 10, p_request_id text default null,
                                p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u uuid := require_user(); p profiles; s shops; grp uuid := gen_random_uuid();
  m jsonb; k text; keys text[]; dur int; price int; n int; i int := 0; t tickets; out_ids uuid[] := '{}';
  prev jsonb; res jsonb; nos int[]; auto boolean := false; slot timestamptz; cap int; need int;
begin
  select * into p from profiles where id = u for update;     -- one booking at a time per customer
  if p.id is null then raise exception 'لازم تسجل دخول الأول.' using errcode = 'P0001'; end if;
  if coalesce(p.phone, '') = '' or length(trim(p.full_name)) < 2 then
    raise exception 'اكتب اسمك ورقم موبايلك الأول.' using errcode = 'P0001';
  end if;
  if p_request_id is not null then
    select result into prev from booking_requests where request_id = p_request_id and customer_id = u;
    if prev is not null then return prev; end if;
  end if;
  if exists (select 1 from tickets where customer_id = u and status in ('requested', 'booked', 'queued', 'called', 'serving', 'done')) then
    raise exception 'عندك حجز شغال بالفعل.' using errcode = 'P0001', hint = 'booking_active';
  end if;
  if jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) not between 1 and 5 then
    raise exception 'عدد الأفراد من 1 لـ 5.' using errcode = 'P0001';
  end if;
  if p_mode not in ('walk', 'car') then raise exception 'طريقة المجي مش مظبوطة.' using errcode = 'P0001'; end if;
  s := lock_shop(p_shop);
  perform enforce_guest_booking_limits(p_shop, p.phone, p_at);
  if not shop_bookable(p_shop) then raise exception 'المحل ده مش بياخد حجوزات من احلقلي دلوقتي.' using errcode = 'P0001'; end if;
  n := jsonb_array_length(p_members);
  if p_at is null then
    if not s.is_open then raise exception 'المحل مقفول دلوقتي. تقدر تختار ميعاد بعدين.' using errcode = 'P0001'; end if;
  else
    slot := appt_start(p_at);
    if slot < now() + make_interval(mins => s.book_lead_min) or slot > now() + make_interval(days => s.book_ahead_days) then
      raise exception 'اختار ميعاد بعد % دقيقة على الأقل، وفي خلال % يوم.', s.book_lead_min, s.book_ahead_days using errcode = 'P0001';
    end if;
    -- an appointment holds a chair for its services (30 min if none) + 5 minutes, and the shop never
    -- has more people at the same moment than chairs (the longest member's services set the length)
    select greatest(count(*), 1) into cap from chairs where shop_id = p_shop;
    select appt_minutes(max(d)) into need from (
      select (select coalesce(sum(svc_minutes(p_shop, x)), 0) from (select distinct x from jsonb_array_elements_text(mm.value) x) xs)::int as d
      from jsonb_array_elements(p_members) mm where jsonb_typeof(mm.value) = 'array') q;
    if appt_in_break(p_shop, slot, slot + make_interval(mins => need - 5)) then
      raise exception 'الميعاد ده في وقت راحة المحل. اختار ساعة تانية.' using errcode = 'P0001', hint = 'shop_break';
    end if;
    if appt_load(p_shop, slot, slot + make_interval(mins => need)) + n > cap then
      raise exception 'الميعاد ده اتملى. اختار ساعة تانية.' using errcode = 'P0001', hint = 'slot_full';
    end if;
  end if;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
  end if;
  for m in select value from jsonb_array_elements(p_members) loop
    i := i + 1;
    -- R9.10: every person picks at least one service, and every service has a price and a length
    if jsonb_typeof(m) <> 'array' then raise exception 'الخدمات مش مظبوطة.' using errcode = 'P0001'; end if;
    select coalesce(array_agg(distinct x), '{}') into keys from jsonb_array_elements_text(m) x;
    if cardinality(keys) = 0 then
      raise exception 'اختار خدمة واحدة على الأقل لكل فرد.' using errcode = 'P0001', hint = 'service_needed';
    end if;
    dur := 0; price := 0;
    foreach k in array keys loop
      if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
      if coalesce(svc_price(s, k), 0) <= 0 or coalesce(svc_minutes(p_shop, k), 0) <= 0 then
        raise exception 'الخدمة دي لسه ملهاش سعر أو مدة في المحل. اختار خدمة تانية.' using errcode = 'P0001', hint = 'service_unpriced';
      end if;
      dur := dur + svc_minutes(p_shop, k);
      price := price + svc_price(s, k);
    end loop;
    insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, phone, source, services,
                         duration_min, price, preferred_chair_id, queue_pos, travel_mode, travel_min, checked_in, status, requested_at, scheduled_at)
    values (p_shop, u, grp, i, n, null,
            case when n > 1 then p.full_name || ' · فرد ' || i else p.full_name end, p.phone, 'app', keys,
            case when dur > 0 then dur else 30 end, price, p_pref_chair, null, p_mode, greatest(0, least(240, p_travel_min)), false, 'requested', now(), slot)
    returning * into t;
    out_ids := out_ids || t.id;
  end loop;

  if s.auto_accept and shop_mode(p_shop) = 'system' then
    begin
      nos := accept_request(grp);
      auto := true;
    exception when others then auto := false;   -- plan full: stays a request for the barber to decide
    end;
  end if;

  if auto then
    perform notify_user(s.owner_id, p_shop, 'bell', case when slot is null then 'حجز جديد اتقبل تلقائي' else 'ميعاد جديد اتأكد تلقائي' end,
      format('%s حجز%s%s.', p.full_name, case when n > 1 then format(' لـ %s أفراد', n) else '' end,
             case when slot is null then ' · رقم ' || array_to_string(array(select '#' || x from unnest(nos) x), ' و')
                  else ' يوم ' || to_char(slot at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI') end));
    res := jsonb_build_object('request_id', grp, 'ticket_ids', to_jsonb(out_ids),
                              'status', case when slot is null then 'accepted' else 'booked' end, 'numbers', to_jsonb(nos));
  else
    perform notify_user(s.owner_id, p_shop, 'bell', case when slot is null then 'طلب حجز جديد' else 'طلب ميعاد جديد' end,
      format('%s عايز يحجز%s%s. اقبل أو ارفض من «الطلبات».', p.full_name, case when n > 1 then format(' لـ %s أفراد', n) else '' end,
             case when slot is null then '' else ' يوم ' || to_char(slot at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI') end));
    perform notify_user(u, p_shop, 'info', 'طلبك اتبعت للمحل', 'الطلب قيد التأكيد لحد ما الحلاق يرد. هنبلغك أول ما يرد.');
    res := jsonb_build_object('request_id', grp, 'ticket_ids', to_jsonb(out_ids), 'status', 'requested');
  end if;
  if p_request_id is not null then
    insert into booking_requests (request_id, customer_id, result) values (p_request_id, u, res);
  end if;
  return res;
end $$;

-- R9.15: ready product and drink lists. The owner ticks the ones the shop sells, sets each price, and they are
--   added in one go (names already in the shop are skipped). The list lives here, not in the app code.
create table if not exists item_presets (
  id serial primary key,
  kind text not null check (kind in ('product', 'drink')),
  name text not null check (length(name) between 2 and 40),
  name_en text not null check (length(name_en) between 2 and 40),
  category text not null default '' check (length(category) <= 30),
  sort int not null default 100,
  unique (kind, name)
);
alter table item_presets enable row level security;
revoke all on item_presets from public, anon, authenticated;

insert into item_presets (kind, name, name_en, category, sort) values
  ('product', 'جل شعر', 'Hair gel', 'شعر', 10),
  ('product', 'واكس شعر', 'Hair wax', 'شعر', 20),
  ('product', 'سبراي شعر', 'Hair spray', 'شعر', 30),
  ('product', 'كريم شعر', 'Hair cream', 'شعر', 40),
  ('product', 'شامبو', 'Shampoo', 'شعر', 50),
  ('product', 'بلسم', 'Conditioner', 'شعر', 60),
  ('product', 'زيت دقن', 'Beard oil', 'دقن', 70),
  ('product', 'بلسم دقن', 'Beard balm', 'دقن', 80),
  ('product', 'كريم حلاقة', 'Shaving cream', 'حلاقة', 90),
  ('product', 'أفتر شيف', 'Aftershave', 'حلاقة', 100),
  ('product', 'ماسك وش', 'Face mask', 'بشرة', 110),
  ('product', 'غسول وش', 'Face wash', 'بشرة', 120),
  ('product', 'برفان', 'Perfume', 'عطور', 130),
  ('product', 'مشط', 'Comb', 'أدوات', 140),
  ('drink', 'مياه', 'Water', 'بارد', 10),
  ('drink', 'بيبسي', 'Pepsi', 'بارد', 20),
  ('drink', 'كوكاكولا', 'Coca-Cola', 'بارد', 30),
  ('drink', 'سفن أب', '7UP', 'بارد', 40),
  ('drink', 'عصير', 'Juice', 'بارد', 50),
  ('drink', 'ريد بول', 'Red Bull', 'بارد', 60),
  ('drink', 'شاي', 'Tea', 'سخن', 70),
  ('drink', 'قهوة تركي', 'Turkish coffee', 'سخن', 80),
  ('drink', 'نسكافيه', 'Nescafé', 'سخن', 90),
  ('drink', 'كابتشينو', 'Cappuccino', 'سخن', 100),
  ('drink', 'ينسون', 'Anise', 'سخن', 110)
on conflict (kind, name) do nothing;

/** The ready list for one kind, with whether the shop already has each name. Staff of the shop. */
create or replace function item_presets_list(p_shop uuid, p_kind text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'name_en', p.name_en, 'category', p.category,
            'have', exists (select 1 from shop_items i where i.shop_id = p_shop and lower(i.name) = lower(p.name))) order by p.sort, p.id)
    from item_presets p where p.kind = p_kind), '[]'::jsonb);
end $$;

/** The owner adds ticked items: [{id, price}]; each needs a price above 0 (R9.10). Returns how many were added. */
create or replace function item_presets_add(p_shop uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare e jsonb; p item_presets; price int; added int := 0;
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'اختار من القايمة الأول.' using errcode = 'P0001';
  end if;
  perform 1 from shops where id = p_shop for update;
  for e in select * from jsonb_array_elements(p_items) loop
    select * into p from item_presets where id = (e->>'id')::int;
    if p.id is null then raise exception 'صنف مش موجود في القايمة.' using errcode = 'P0001'; end if;
    price := case when (e->>'price') ~ '^[0-9]{1,6}$' then (e->>'price')::int end;
    if price is null or price <= 0 or price > 100000 then
      raise exception 'اكتب سعر «%».', p.name using errcode = 'P0001', hint = 'bad_price';
    end if;
    if exists (select 1 from shop_items where shop_id = p_shop and lower(name) = lower(p.name)) then continue; end if;
    insert into shop_items (shop_id, kind, name, category, price, track_stock)
    values (p_shop, p.kind, p.name, p.category, price, p.kind = 'product');
    added := added + 1;
  end loop;
  return added;
end $$;

do $$
begin
  revoke all on function item_presets_list(uuid, text), item_presets_add(uuid, jsonb) from public, anon;
  grant execute on function item_presets_list(uuid, text), item_presets_add(uuid, jsonb) to authenticated;
end $$;
