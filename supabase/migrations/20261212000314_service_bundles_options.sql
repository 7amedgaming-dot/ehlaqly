-- R13.5 rest: service bundles and options (add-ons).
--   * shop_bundles: a name, 2 – 6 services and one price. Wherever a person's services are exactly a bundle's
--     services, the bundle price is used: book (each person), shop_add_walk_in, shop_desk_book,
--     shop_choose_arrival_services. In the POS a bundle line (kind 'bundle') becomes its service lines, each at its
--     share of the bundle price, so reports, returns and commissions see ordinary service lines.
--   * shop_service_options: an add-on of one service (name and price, e.g. «شعر طويل» +20). Sold in the POS as its own
--     line (kind 'option' → a 'custom' line priced by the server); customers see them on the shop page.
--   * Owner only: shop_bundle_save / _delete, shop_option_save / _delete. Read: shop_extras(shop) (public for a
--     visible shop, active only; the team sees all). Changes are in the shop audit log.
--   Each redefined function starts from its live version (migration 313).

create table if not exists shop_bundles (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  name text not null check (length(name) between 2 and 40),
  services text[] not null check (cardinality(services) between 2 and 6 and array_position(services, null) is null),
  price int not null check (price between 1 and 100000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, name)
);
create table if not exists shop_service_options (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  key text not null references service_catalog(key) on delete cascade,
  name text not null check (length(name) between 2 and 40),
  price int not null check (price between 0 and 100000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, key, name)
);
create index if not exists shop_bundles_shop on shop_bundles (shop_id);
create index if not exists shop_service_options_shop on shop_service_options (shop_id);
alter table shop_bundles enable row level security;            -- no policies: read through shop_extras
alter table shop_service_options enable row level security;
revoke all on shop_bundles, shop_service_options from public, anon, authenticated;
drop trigger if exists shop_bundles_audit on shop_bundles;
create trigger shop_bundles_audit after insert or update or delete on shop_bundles for each row execute function audit_row();
drop trigger if exists shop_service_options_audit on shop_service_options;
create trigger shop_service_options_audit after insert or update or delete on shop_service_options for each row execute function audit_row();

/** Internal: the price of an active bundle whose services are exactly these (order and repeats ignored), or null. */
create or replace function bundle_price(p_shop uuid, p_keys text[]) returns int
language sql stable security definer set search_path = public as $$
  select b.price from shop_bundles b
  where b.shop_id = p_shop and b.active and coalesce(cardinality(p_keys), 0) >= 2
    and array(select distinct x from unnest(b.services) x order by 1) = array(select distinct x from unnest(p_keys) x order by 1)
    and not exists (select 1 from unnest(b.services) x where not svc_offered(p_shop, x))
  order by b.price limit 1
$$;

/** Owner: create (p_id null) or change a bundle. Returns its id. */
create or replace function shop_bundle_save(p_shop uuid, p_id uuid, p_name text, p_services text[], p_price int, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, '')); v_keys text[]; v_id uuid;
begin
  perform require_owner(p_shop);
  if length(v_name) not between 2 and 40 then raise exception 'اسم الباقة من 2 لـ 40 حرف.' using errcode = 'P0001'; end if;
  select array_agg(distinct x order by x) into v_keys from unnest(coalesce(p_services, '{}')) x where x is not null;
  if coalesce(cardinality(v_keys), 0) not between 2 and 6 then raise exception 'الباقة من 2 لـ 6 خدمات.' using errcode = 'P0001'; end if;
  if exists (select 1 from unnest(v_keys) x where not svc_offered(p_shop, x)) then
    raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001';
  end if;
  if p_price is null or p_price not between 1 and 100000 then raise exception 'السعر من 1 لـ 100000 جنيه.' using errcode = 'P0001'; end if;
  if exists (select 1 from shop_bundles where shop_id = p_shop and lower(name) = lower(v_name) and id is distinct from p_id) then
    raise exception 'فيه باقة بنفس الاسم.' using errcode = 'P0001';
  end if;
  if p_id is null then
    if (select count(*) from shop_bundles where shop_id = p_shop) >= 30 then raise exception 'أقصى عدد 30 باقة.' using errcode = 'P0001'; end if;
    insert into shop_bundles (shop_id, name, services, price, active) values (p_shop, v_name, v_keys, p_price, coalesce(p_active, true))
    returning id into v_id;
  else
    update shop_bundles set name = v_name, services = v_keys, price = p_price, active = coalesce(p_active, true), updated_at = now()
    where id = p_id and shop_id = p_shop returning id into v_id;
    if v_id is null then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001'; end if;
  end if;
  return v_id;
end $$;

create or replace function shop_bundle_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b shop_bundles;
begin
  select * into b from shop_bundles where id = p_id;
  if b.id is null then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_owner(b.shop_id);
  delete from shop_bundles where id = p_id;   -- invoices keep their own copy of the lines
end $$;

/** Owner: create (p_id null) or change an add-on of a service. Returns its id. */
create or replace function shop_option_save(p_shop uuid, p_id uuid, p_key text, p_name text, p_price int, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, '')); v_id uuid;
begin
  perform require_owner(p_shop);
  if not svc_offered(p_shop, p_key) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
  if length(v_name) not between 2 and 40 then raise exception 'اسم الإضافة من 2 لـ 40 حرف.' using errcode = 'P0001'; end if;
  if p_price is null or p_price not between 0 and 100000 then raise exception 'السعر من 0 لـ 100000 جنيه.' using errcode = 'P0001'; end if;
  if exists (select 1 from shop_service_options where shop_id = p_shop and key = p_key and lower(name) = lower(v_name) and id is distinct from p_id) then
    raise exception 'فيه إضافة بنفس الاسم للخدمة دي.' using errcode = 'P0001';
  end if;
  if p_id is null then
    if (select count(*) from shop_service_options where shop_id = p_shop) >= 60 then raise exception 'أقصى عدد 60 إضافة.' using errcode = 'P0001'; end if;
    insert into shop_service_options (shop_id, key, name, price, active) values (p_shop, p_key, v_name, p_price, coalesce(p_active, true))
    returning id into v_id;
  else
    update shop_service_options set key = p_key, name = v_name, price = p_price, active = coalesce(p_active, true), updated_at = now()
    where id = p_id and shop_id = p_shop returning id into v_id;
    if v_id is null then raise exception 'الإضافة دي مش موجودة.' using errcode = 'P0001'; end if;
  end if;
  return v_id;
end $$;

create or replace function shop_option_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o shop_service_options;
begin
  select * into o from shop_service_options where id = p_id;
  if o.id is null then raise exception 'الإضافة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_owner(o.shop_id);
  delete from shop_service_options where id = p_id;
end $$;

/** Bundles and add-ons: active ones for anyone who can see the shop; all of them for the shop's team. */
create or replace function shop_extras(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare team boolean := shop_role(p_shop) is not null; s shops;
begin
  if not team and not shop_visible(p_shop) then return jsonb_build_object('bundles', '[]'::jsonb, 'options', '[]'::jsonb); end if;
  select * into s from shops where id = p_shop;
  return jsonb_build_object(
    'bundles', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'services', b.services, 'price', b.price,
        'regular', (select coalesce(sum(svc_price(s, x)), 0) from unnest(b.services) x), 'active', b.active) order by b.price)
      from shop_bundles b where b.shop_id = p_shop and (team or b.active)
        and not exists (select 1 from unnest(b.services) x where not svc_offered(p_shop, x))), '[]'::jsonb),
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'key', o.key, 'name', o.name, 'price', o.price, 'active', o.active)
        order by o.key, o.price) from shop_service_options o
      where o.shop_id = p_shop and (team or o.active) and svc_offered(p_shop, o.key)), '[]'::jsonb));
end $$;

-- ============================================================ bundle prices where the services are chosen
-- live version from 20261212000313_worker_service_prices.sql:81
create or replace function book(p_shop uuid, p_members jsonb, p_pref_chair uuid default null,
                                p_mode text default 'walk', p_travel_min int default 10, p_request_id text default null,
                                p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  booking_day date := (now() at time zone 'Africa/Cairo')::date; booking_number int;
  u uuid := require_user(); p profiles; s shops; grp uuid := gen_random_uuid();
  m jsonb; k text; keys text[]; dur int; price int; n int; i int := 0; t tickets; out_ids uuid[] := '{}';
  member_services jsonb; worker uuid; own_workers uuid[]; workers uuid[] := '{}';
  slot_state text; durations int[] := '{}';
  prev jsonb; res jsonb; nos int[]; auto boolean := false; slot timestamptz;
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
  if exists (select 1 from tickets where customer_id = u and (status in ('requested', 'booked', 'queued', 'called', 'serving') or (status = 'done' and not checkout_managed))) then
    raise exception 'عندك حجز شغال بالفعل.' using errcode = 'P0001', hint = 'booking_active';
  end if;
  if jsonb_typeof(p_members) is distinct from 'array' or jsonb_array_length(p_members) not between 1 and 5 then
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

  end if;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
  end if;
  booking_number := reserve_booking_number(p_shop, booking_day);
  for m in select value from jsonb_array_elements(p_members) loop
    i := i + 1;
    -- R9.10: a person can choose no services. Each selected service needs a price and a duration.
    member_services := case when jsonb_typeof(m) = 'object' then coalesce(m->'services', '[]'::jsonb) else m end;
    if jsonb_typeof(member_services) is distinct from 'array' then
      raise exception 'الخدمات مش مظبوطة.' using errcode = 'P0001';
    end if;
    select coalesce(array_agg(distinct x), '{}') into keys from jsonb_array_elements_text(member_services) x;
    worker := p_pref_chair;
    if jsonb_typeof(m) = 'object' then
      worker := (m->>'chair_id')::uuid;
      select coalesce(array_agg(distinct c.chair_id), '{}') into own_workers
      from service_catalog c where c.shop_id = p_shop and c.key = any(keys) and c.chair_id is not null;
      if cardinality(own_workers) > 1 or (worker is not null and own_workers[1] is distinct from worker and cardinality(own_workers) > 0) then
        raise exception 'اختار خدمات لنفس الحلاق لكل فرد.' using errcode = 'P0001';
      end if;
      worker := coalesce(worker, own_workers[1]);
      if worker is not null and not exists (select 1 from chairs where id = worker and shop_id = p_shop) then
        raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
      end if;
    end if;
    dur := 0; price := 0;
    foreach k in array keys loop
      if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
      if coalesce(svc_price(s, k), 0) <= 0 or coalesce(svc_minutes(p_shop, k), 0) <= 0 then
        raise exception 'الخدمة دي لسه ملهاش سعر أو مدة في المحل. اختار خدمة تانية.' using errcode = 'P0001', hint = 'service_unpriced';
      end if;
      dur := dur + svc_minutes(p_shop, k);
      price := price + svc_price_for(s, k, worker);   -- R13.5: the chosen barber's own price, if set
    end loop;
    price := coalesce(bundle_price(p_shop, keys), price);   -- R13.5: exactly a bundle's services → the bundle's price
    workers := array_append(workers, worker);
    durations := array_append(durations, case when dur > 0 then dur else 30 end);
    insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, phone, source, services,
                         duration_min, price, preferred_chair_id, queue_pos, travel_mode, travel_min, checked_in, status, requested_at, scheduled_at, checkout_managed, booking_no, booking_day)
    values (p_shop, u, grp, i, n, null,
            case when n > 1 then p.full_name || ' · فرد ' || i else p.full_name end, p.phone, 'app', keys,
            case when dur > 0 then dur else 30 end, price, worker, null, p_mode, greatest(0, least(240, p_travel_min)), false, 'requested', now(), slot, cardinality(keys) = 0, booking_number, booking_day)
    returning * into t;
    out_ids := out_ids || t.id;
  end loop;

  -- The same availability calculation as the customer calendar, while holding the shop lock.
  if slot is not null then
    slot_state := customer_slot_state(p_shop, slot, durations, workers, grp);
    if slot_state <> 'available' then
      if slot_state = 'unavailable' then
        raise exception 'الميعاد ده خارج مواعيد الحجز أو في وقت راحة المحل. اختار ساعة تانية.' using errcode = 'P0001', hint = 'shop_break';
      end if;
      if slot_state = 'worker_full' then
        raise exception 'الحلاق ده عنده حجز في الميعاد ده.' using errcode = 'P0001', hint = 'slot_full';
      end if;
      raise exception 'الميعاد ده اتملى. اختار ساعة تانية.' using errcode = 'P0001', hint = 'slot_full';
    end if;
  end if;

  if s.auto_accept and shop_has(p_shop, 'auto_accept') then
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

-- live version from 20261212000313_worker_service_prices.sql:210
create or replace function shop_add_walk_in(p_shop uuid, p_services text[], p_pref_chair uuid default null, p_name text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare s shops; k text; dur int := 0; price int := 0; t tickets; no_ int;
begin
  perform require_staff(p_shop);
  s := lock_shop(p_shop);
  if p_services is null or cardinality(p_services) = 0 then raise exception 'اختار خدمة.' using errcode = 'P0001'; end if;
  foreach k in array p_services loop
    if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
    dur := dur + (select duration_min from service_catalog where key = k);
    price := price + svc_price_for(s, k, p_pref_chair);
  end loop;
  price := coalesce(bundle_price(p_shop, p_services), price);
  update shops set next_ticket_no = next_ticket_no + 1 where id = p_shop returning next_ticket_no - 1 into no_;
  insert into tickets (shop_id, no, name, source, services, duration_min, price, preferred_chair_id, queue_pos, checked_in)
  values (p_shop, no_, coalesce(nullif(trim(p_name), ''), 'زبون'), 'walk_in', p_services, dur, price, p_pref_chair,
          (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = p_shop), true)
  returning * into t;
  perform settle_shop(p_shop, now());
  return t.id;
end $$;

-- live version from 20261212000313_worker_service_prices.sql:232
create or replace function shop_desk_book(p_shop uuid, p_name text, p_phone text, p_services text[],
                                          p_at timestamptz default null, p_pref_chair uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s shops; k text; dur int := 0; price int := 0; t tickets; no_ int; slot timestamptz; slot_end timestamptz; cap int;
        nm text := nullif(trim(coalesce(p_name, '')), ''); ph text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
begin
  perform require_staff(p_shop);
  perform require_feature(p_shop, 'queue');
  s := lock_shop(p_shop);
  if nm is null then raise exception 'اكتب اسم الزبون.' using errcode = 'P0001'; end if;
  if length(nm) > 60 then raise exception 'الاسم طويل.' using errcode = 'P0001'; end if;
  if ph is not null and ph !~ '^(01[0125][0-9]{8}|\+[0-9]{8,15})$' then raise exception 'رقم الموبايل مش مظبوط.' using errcode = 'P0001'; end if;
  if p_services is null or cardinality(p_services) = 0 then raise exception 'اختار خدمة.' using errcode = 'P0001'; end if;
  foreach k in array p_services loop
    if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
    dur := dur + svc_minutes(p_shop, k);
    price := price + svc_price_for(s, k, p_pref_chair);
  end loop;
  price := coalesce(bundle_price(p_shop, p_services), price);
  if dur = 0 then dur := 30; end if;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الكرسي ده مش في المحل.' using errcode = 'P0001';
  end if;

  if p_at is null then
    update shops set next_ticket_no = next_ticket_no + 1 where id = p_shop returning next_ticket_no - 1 into no_;
    insert into tickets (shop_id, no, name, phone, source, services, duration_min, price, preferred_chair_id, queue_pos, checked_in, responded_at)
    values (p_shop, no_, nm, ph, 'walk_in', p_services, dur, price, p_pref_chair,
            (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = p_shop), false, now())
    returning * into t;
    perform settle_shop(p_shop, now());
  else
    slot := slot_of(p_at);
    if slot < now() then raise exception 'الميعاد ده فات.' using errcode = 'P0001'; end if;
    if slot > now() + interval '60 days' then raise exception 'الميعاد بعيد أوي.' using errcode = 'P0001'; end if;
    select greatest(count(*), 1)::int into cap from chairs where shop_id = p_shop;
    slot_end := slot + make_interval(mins => appt_minutes(dur));
    if appt_load(p_shop, slot, slot_end) >= cap then
      raise exception 'الميعاد ده اتملى. اختار ميعاد تاني.' using errcode = 'P0001', hint = 'slot_full';
    end if;
    if p_pref_chair is not null and exists (
      select 1 from tickets b where b.shop_id = p_shop and coalesce(b.chair_id, b.preferred_chair_id) = p_pref_chair
        and b.status in ('requested', 'booked', 'queued', 'called', 'serving')
        and b.scheduled_at < slot_end
        and b.scheduled_at + make_interval(mins => appt_minutes(b.duration_min)) > slot
    ) then
      raise exception 'الحلاق ده عنده حجز في الميعاد ده.' using errcode = 'P0001', hint = 'slot_full';
    end if;
    insert into tickets (shop_id, group_id, group_index, group_size, no, name, phone, source, services, duration_min, price,
                         preferred_chair_id, queue_pos, checked_in, status, requested_at, responded_at, scheduled_at)
    values (p_shop, gen_random_uuid(), 1, 1, null, nm, ph, 'walk_in', p_services, dur, price, p_pref_chair, null, false,
            'booked', now(), now(), slot)
    returning * into t;
  end if;
  return jsonb_build_object('id', t.id, 'no', t.no, 'status', t.status, 'scheduled_at', t.scheduled_at);
end $$;

-- live version from 20261212000313_worker_service_prices.sql:289
create or replace function shop_choose_arrival_services(p_ticket uuid, p_services text[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  t tickets; s shops; k text; chosen text[]; amount int := 0; duration int := 0;
  service_price int; service_duration int; service_chair uuid;
begin
  select * into t from tickets where id = p_ticket;
  if not found then raise exception 'لا صلاحية.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  perform require_shop_perm(t.shop_id, 'queue');
  s := lock_shop(t.shop_id);
  select * into t from tickets where id = p_ticket for update;
  if t.source is distinct from 'app' or t.status not in ('queued', 'called', 'serving')
    or cardinality(t.services) > 0 then
    raise exception 'اختيار الخدمة مش متاح للحجز ده.' using errcode = 'P0001';
  end if;
  if coalesce(cardinality(p_services), 0) not between 1 and 20 or array_position(p_services, null) is not null then
    raise exception 'الخدمات مش مظبوطة.' using errcode = 'P0001';
  end if;
  select array_agg(key order by first_position) into chosen
    from (select key, min(position) as first_position from unnest(p_services) with ordinality as item(key, position) group by key) unique_services;
  foreach k in array chosen loop
    service_price := svc_price_for(s, k, coalesce(t.chair_id, t.preferred_chair_id));
    service_duration := svc_minutes(s.id, k);
    select c.chair_id into service_chair from service_catalog c where c.shop_id = s.id and c.key = k;
    if not svc_offered(s.id, k) or coalesce(service_price, 0) <= 0 or coalesce(service_duration, 0) <= 0 then
      raise exception 'الخدمة مش متاحة أو سعرها ومدتها مش محددين.' using errcode = 'P0001', hint = 'service_unpriced';
    end if;
    if service_chair is not null and service_chair is distinct from coalesce(t.chair_id, t.preferred_chair_id) then
      raise exception 'الحلاق مش بيقدم الخدمة دي للحجز ده.' using errcode = 'P0001';
    end if;
    amount := amount + service_price;
    duration := duration + service_duration;
  end loop;
  amount := coalesce(bundle_price(s.id, chosen), amount);
  update tickets set services = chosen, price = amount, checkout_managed = true,
    duration_min = case when scheduled_at is null and status in ('queued', 'called') then duration else duration_min end
    where id = t.id;
end $$;

-- live version from 20261212000313_worker_service_prices.sql:329
create or replace function pos_sell(p_shop uuid, p_key text, p_lines jsonb, p_discount int default 0, p_pay text default 'cash',
                                    p_customer uuid default null, p_name text default '', p_phone text default null,
                                    p_source text default null, p_ticket uuid default null, p_barber text default '', p_note text default '',
                                    p_payments jsonb default null, p_tip int default 0, p_account uuid default null,
                                    p_promo text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; r receipts; t tickets; it jsonb; ln jsonb; clean jsonb := '[]'::jsonb; sub int := 0; no_ int; ph text;
        q int; pr int; nm text; k_ text; i shop_items; c shop_customers; src text; cust uuid; tkt_keys text[] := '{}';
        left_keys text[] := '{}'; left_amt int := 0; cur_sum int := 0; bp int; pos_ int; gift int;
        pays jsonb := null; pp jsonb; psum int := 0; lim int; owed int;
        st acc_settings; free_hand boolean; wch uuid; tch uuid;
        opt shop_service_options; bd shop_bundles; bsum int; brest int; bi int; bk text; bpr int; pr2 int; ld int; ldsum int := 0; wk text; overrides jsonb := '[]'::jsonb;
        pm shop_promos; pdisc int := 0; acct acc_accounts;
begin
  perform require_shop_perm(p_shop, 'pos');   -- R26: roles without «pos» (the accountant) don't sell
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
  select * into st from acc_settings where shop_id = p_shop;
  free_hand := shop_role(p_shop) in ('owner', 'admin', 'manager');
  if coalesce(p_tip, 0) not between 0 and 100000 then raise exception 'البقشيش مش مظبوط.' using errcode = 'P0001'; end if;
  if coalesce(p_pay, 'cash') not in ('cash', 'card', 'wallet', 'vodafone_cash', 'instapay', 'other', 'split', 'credit') then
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
    left_keys := coalesce(t.services, '{}');
    left_amt := greatest(coalesce(t.price, 0), 0);
    tch := coalesce(t.chair_id, t.preferred_chair_id);
    select coalesce(sum(svc_price_for(s, k, tch)), 0) into cur_sum from unnest(left_keys) k;
  end if;

  for it in select * from jsonb_array_elements(p_lines) loop
    k_ := coalesce(it->>'kind', 'service');
    if it->>'qty' is not null and (it->>'qty') !~ '^[0-9]{1,2}$' then raise exception 'الكمية من 1 لـ 99.' using errcode = 'P0001'; end if;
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
      -- R13.5: the price of the one worker named on the line (a shared line «أ + ب» keeps the shop price),
      -- else of the booking's barber for a booked service
      wch := case when position(' + ' in coalesce(it->>'worker', '')) = 0 then
               (select id from chairs where shop_id = p_shop and barber_name = nullif(trim(coalesce(it->>'worker', '')), '') order by position limit 1) end;
      pr := svc_price_for(s, it->>'key', coalesce(wch, case when (it->>'key') = any (tkt_keys) then tch end));
      pos_ := array_position(left_keys, it->>'key');
      if pos_ is not null then
        -- one unit from the booking, at its share of the booked price
        bp := case when cardinality(left_keys) = 1 then left_amt
                   when cur_sum > 0 then least(left_amt, round(pr::numeric * t.price / cur_sum)::int)
                   else 0 end;
        left_amt := left_amt - bp;
        left_keys := left_keys[1:pos_ - 1] || left_keys[pos_ + 1:];
        clean := clean || jsonb_build_array(jsonb_build_object('kind', 'service', 'key', it->>'key', 'name', nm, 'price', bp, 'qty', 1, 'total', bp, 'booked', true));
        sub := sub + bp;
        q := q - 1;
        continue when q = 0;
      end if;
      ln := jsonb_build_object('kind', 'service', 'key', it->>'key', 'name', nm, 'price', pr, 'qty', q, 'total', pr * q);
    elsif k_ in ('product', 'drink') then
      if coalesce(it->>'item_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'صنف مش معروف.' using errcode = 'P0001'; end if;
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
      if coalesce(it->>'price', '') !~ '^[0-9]{1,6}$' then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
      pr := (it->>'price')::int;
      if pr is null or pr not between 0 and 100000 then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
      ln := jsonb_build_object('kind', 'custom', 'name', nm, 'price', pr, 'qty', q, 'total', pr * q);
    elsif k_ = 'option' then
      -- R13.5 an add-on to a service (e.g. long hair), sold as its own line at the owner's price
      if coalesce(it->>'option_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'إضافة مش معروفة.' using errcode = 'P0001'; end if;
      select * into opt from shop_service_options where id = (it->>'option_id')::uuid and shop_id = p_shop and active;
      if opt.id is null or not svc_offered(p_shop, opt.key) then raise exception 'الإضافة دي مش متاحة.' using errcode = 'P0001'; end if;
      nm := left((select name from service_catalog where key = opt.key) || ' · ' || opt.name, 60);
      pr := opt.price;
      ln := jsonb_build_object('kind', 'custom', 'name', nm, 'price', pr, 'qty', q, 'total', pr * q, 'option_id', opt.id);
    elsif k_ = 'bundle' then
      -- R13.5 a bundle: its services, each at its share of the bundle price (by the shop prices, the last takes the rest)
      if coalesce(it->>'bundle_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'باقة مش معروفة.' using errcode = 'P0001'; end if;
      select * into bd from shop_bundles where id = (it->>'bundle_id')::uuid and shop_id = p_shop and active;
      if bd.id is null or exists (select 1 from unnest(bd.services) x where not svc_offered(p_shop, x)) then
        raise exception 'الباقة دي مش متاحة.' using errcode = 'P0001';
      end if;
      wk := nullif(trim(coalesce(it->>'worker', '')), '');
      if wk is not null and (cardinality(string_to_array(wk, ' + ')) > 3
         or exists (select 1 from unnest(string_to_array(wk, ' + ')) w where not exists (select 1 from chairs where shop_id = p_shop and barber_name = w))) then
        raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
      end if;
      select coalesce(sum(svc_price(s, x)), 0) into bsum from unnest(bd.services) x;
      brest := bd.price; bi := 0;
      foreach bk in array bd.services loop
        bi := bi + 1;
        bpr := case when bi = cardinality(bd.services) then brest
                    when bsum > 0 then least(brest, round(svc_price(s, bk)::numeric * bd.price / bsum)::int) else 0 end;
        brest := brest - bpr;
        clean := clean || jsonb_build_array(jsonb_build_object('kind', 'service', 'key', bk, 'name', (select name from service_catalog where key = bk),
          'price', bpr, 'qty', q, 'total', bpr * q, 'bundle', bd.name)
          || case when wk is not null then jsonb_build_object('worker', left(wk, 60)) else '{}'::jsonb end);
      end loop;
      sub := sub + bd.price * q;
      continue;
    else
      raise exception 'نوع مش معروف.' using errcode = 'P0001';
    end if;
    -- R14.4 its own price (owner / manager), logged
    if k_ <> 'custom' and it ? 'price' and (it->>'price') is not null then
      if (it->>'price') !~ '^[0-9]{1,6}$' or (it->>'price')::int > 100000 then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
      pr2 := (it->>'price')::int;
      if pr2 <> pr then
        if not free_hand then raise exception 'تغيير السعر لصاحب المحل أو المدير بس.' using errcode = 'P0001', hint = 'role_denied'; end if;
        overrides := overrides || jsonb_build_array(jsonb_build_object('name', ln->>'name', 'list_price', pr, 'price', pr2, 'qty', q));
        ln := ln || jsonb_build_object('price', pr2, 'total', pr2 * q, 'list_price', pr);
        pr := pr2;
      end if;
    end if;
    -- R14.5 a discount on the line; a line given away needs a reason
    if it ? 'disc' and (it->>'disc') is not null then
      if (it->>'disc') !~ '^[0-9]{1,6}$' or (it->>'disc')::int > pr * q then raise exception 'خصم السطر أكبر من سعره.' using errcode = 'P0001'; end if;
      ld := (it->>'disc')::int;
      if ld > 0 and ld = pr * q and length(trim(coalesce(it->>'free_reason', ''))) < 2 then
        raise exception '«%» ببلاش؟ اكتب السبب.', ln->>'name' using errcode = 'P0001';
      end if;
      if ld > 0 then
        ln := ln || jsonb_build_object('disc', ld) || case when ld = pr * q then jsonb_build_object('free_reason', left(trim(it->>'free_reason'), 80)) else '{}'::jsonb end;
        ldsum := ldsum + ld;
      end if;
    end if;
    -- R14.3 the worker who did this line
    wk := nullif(trim(coalesce(it->>'worker', '')), '');
    if wk is not null then
      -- «أحمد + علي»: the line is shared, and so is its commission (R17.4)
      if cardinality(string_to_array(wk, ' + ')) > 3
         or exists (select 1 from unnest(string_to_array(wk, ' + ')) w where not exists (select 1 from chairs where shop_id = p_shop and barber_name = w)) then
        raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
      end if;
      ln := ln || jsonb_build_object('worker', left(wk, 60));
    end if;
    clean := clean || jsonb_build_array(ln);
    sub := sub + pr * q;
  end loop;
  if sub > 1000000 then raise exception 'الحساب كبير أوي.' using errcode = 'P0001'; end if;
  if coalesce(p_discount, 0) < 0 then raise exception 'الخصم مش مظبوط.' using errcode = 'P0001'; end if;
  -- R14.5 a shop promo code
  if nullif(trim(coalesce(p_promo, '')), '') is not null then
    select * into pm from shop_promos where shop_id = p_shop and code = upper(trim(p_promo)) for update;
    if pm.id is null or not pm.active or pm.expires_at <= now() or (pm.max_uses is not null and pm.used >= pm.max_uses) then
      raise exception 'الكود ده مش شغال.' using errcode = 'P0001';
    end if;
    pdisc := case when pm.kind = 'pct' then floor((sub - ldsum - coalesce(p_discount, 0)) * pm.value / 100.0)::int
                  else least(pm.value, sub - ldsum - coalesce(p_discount, 0)) end;
    update shop_promos set used = used + 1 where id = pm.id;
  end if;
  p_discount := coalesce(p_discount, 0) + ldsum + greatest(pdisc, 0);
  if p_discount > sub then raise exception 'الخصم أكبر من الحساب.' using errcode = 'P0001'; end if;
  -- R14.5 the staff cap (owner / manager are not capped; a promo code is the owner's own offer)
  if not free_hand and (p_discount - greatest(pdisc, 0)) * 100 > sub * coalesce(st.max_discount_pct, 100) then
    raise exception 'أقصى خصم مسموح لك % في المية. كلّم صاحب المحل.', coalesce(st.max_discount_pct, 100) using errcode = 'P0001', hint = 'role_denied';
  end if;

  -- Apply the first service only once, using its line price from the booking.
  if t.id is not null and (t.loyalty_reward or (t.status in ('queued', 'called', 'serving') and loyalty_free_next(t.shop_id, t.customer_id))) then
    select (line->>'price')::int into gift from jsonb_array_elements(clean) with ordinality items(line, ord)
    where line->>'kind' = 'service' and (coalesce(cardinality(t.services), 0) = 0
      or (line->>'key' = t.services[1] and line->>'booked' = 'true')) order by ord limit 1;
    p_discount := greatest(coalesce(p_discount, 0), case when t.checkout_managed
      then least(coalesce(t.pay_discount, 0), coalesce(gift, 0))
      else coalesce(loyalty_gift(t.shop_id, gift), 0) end);
  end if;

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

  -- R14.7 split: the full total across two to four methods (no credit inside a split)
  if p_pay = 'split' then
    if p_payments is null or jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) not between 2 and 4 then
      raise exception 'قسّم الحساب على طريقتين لحد ٤.' using errcode = 'P0001';
    end if;
    pays := '[]'::jsonb;
    for pp in select * from jsonb_array_elements(p_payments) loop
      if coalesce(pp->>'method', '') not in ('cash', 'card', 'wallet', 'vodafone_cash', 'instapay', 'other') then
        raise exception 'طريقة دفع مش مظبوطة.' using errcode = 'P0001';
      end if;
      if coalesce(pp->>'amount', '') !~ '^[0-9]{1,7}$' or (pp->>'amount')::int <= 0 then
        raise exception 'كل جزء لازم يبقى مبلغ أكبر من صفر.' using errcode = 'P0001';
      end if;
      pays := pays || jsonb_build_array(jsonb_build_object('method', pp->>'method', 'amount', (pp->>'amount')::int));
      psum := psum + (pp->>'amount')::int;
    end loop;
    if psum <> sub - coalesce(p_discount, 0) then
      raise exception 'مجموع الأجزاء (%) لازم يساوي الحساب (%).', psum, sub - coalesce(p_discount, 0) using errcode = 'P0001';
    end if;
  end if;

  -- R14.6 one of the shop's own accounts (bank, custom)
  if p_account is not null then
    if p_pay in ('split', 'credit') then raise exception 'الحساب بيتختار مع طريقة دفع واحدة.' using errcode = 'P0001'; end if;
    select * into acct from acc_accounts where id = p_account and shop_id = p_shop and active;
    if acct.id is null then raise exception 'الحساب ده مش في محلك.' using errcode = 'P0001'; end if;
  end if;

  -- R14.8 credit (آجل): the whole invoice, for a customer in the book, within the owner's limit per customer
  if p_pay = 'credit' then
    if cust is null then raise exception 'الآجل لزبون متسجل بس: اختار الزبون أو اكتب رقمه.' using errcode = 'P0001'; end if;
    select credit_limit into lim from acc_settings where shop_id = p_shop;
    if coalesce(lim, 0) <= 0 then raise exception 'الآجل مقفول في المحل. صاحب المحل يفتحه من «الحسابات».' using errcode = 'P0001'; end if;
    select coalesce(sum(total), 0) into owed from receipts
      where customer_id = cust and pay_method = 'credit' and credit_paid_at is null and voided_at is null;
    if owed + sub - coalesce(p_discount, 0) > lim then
      raise exception 'الزبون ده عليه % جنيه، والحد % جنيه.', owed, lim using errcode = 'P0001', hint = 'credit_limit';
    end if;
  end if;

  src := coalesce(p_source, case when t.id is not null then 'app' when cust is not null then 'regular' else 'street' end);
  if src not in ('street', 'regular', 'app', 'phone', 'home') then raise exception 'اختار الزبون جه منين.' using errcode = 'P0001'; end if;

  update shops set next_receipt_no = next_receipt_no + 1 where id = p_shop returning next_receipt_no - 1 into no_;
  insert into receipts (shop_id, no, ticket_id, barber, customer_name, customer_phone, source, items, discount, total, pay_method,
                        note, created_by, customer_id, idem_key, payments, tip, account_id, pay_label, promo)
  values (p_shop, no_, t.id, left(trim(coalesce(p_barber, '')), 60),
          left(coalesce(nullif(trim(coalesce(p_name, '')), ''), c.name, t.name, ''), 60), coalesce(ph, c.phone),
          src, clean, coalesce(p_discount, 0), sub - coalesce(p_discount, 0), coalesce(p_pay, 'cash'),
          left(trim(coalesce(p_note, '')), 200), auth.uid(), cust, p_key, pays, coalesce(p_tip, 0), acct.id, coalesce(left(acct.name, 40), ''), pm.code)
  returning * into r;

  insert into stock_moves (shop_id, item_id, delta, reason, receipt_id, stock_after, created_by)
  select p_shop, (l->>'item_id')::uuid, -(l->>'qty')::int, 'sale', r.id, (l->>'stock_after')::int, auth.uid()
  from jsonb_array_elements(clean) l where l->>'stock_after' is not null;

  if jsonb_array_length(overrides) > 0 then
    perform audit_write(p_shop, 'receipt.price', 'receipts', r.id::text, null, jsonb_build_object('no', r.no, 'lines', overrides), 'سعر غير سعر القائمة');
  end if;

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

do $$ begin
  revoke all on function bundle_price(uuid, text[]) from public, anon, authenticated;
  revoke all on function shop_bundle_save(uuid, uuid, text, text[], int, boolean), shop_bundle_delete(uuid),
    shop_option_save(uuid, uuid, text, text, int, boolean), shop_option_delete(uuid) from public, anon;
  grant execute on function shop_bundle_save(uuid, uuid, text, text[], int, boolean), shop_bundle_delete(uuid),
    shop_option_save(uuid, uuid, text, text, int, boolean), shop_option_delete(uuid) to authenticated;
  grant execute on function shop_extras(uuid) to anon, authenticated;
end $$;
