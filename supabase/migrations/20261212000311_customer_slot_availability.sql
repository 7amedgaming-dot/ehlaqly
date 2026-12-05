-- Availability contains times and statuses only. The booking write checks the same rules under its shop lock.
create function customer_slot_state(p_shop uuid, p_at timestamptz, p_minutes int[], p_workers uuid[], p_skip uuid default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  s shops;
  reserved_minutes int := (select max(appt_minutes(minutes)) from unnest(p_minutes) minutes);
  service_end timestamptz := p_at + make_interval(mins => reserved_minutes - 5);
  reserved_end timestamptz := p_at + make_interval(mins => reserved_minutes);
  start_day date := (p_at at time zone 'Africa/Cairo')::date;
  end_day date := ((service_end - interval '1 second') at time zone 'Africa/Cairo')::date;
  day_boundary timestamptz := ((start_day + 1)::timestamp at time zone 'Africa/Cairo');
  today date := (now() at time zone 'Africa/Cairo')::date;
  eligible uuid[];
  selected_count int;
  distinct_count int;
  capacity int;
begin
  select * into s from shops where id = p_shop;
  if not found or p_at < now() + make_interval(mins => s.book_lead_min)
    or p_at > now() + make_interval(days => s.book_ahead_days)
    or not shop_open_at(p_shop, p_at)
    or not shop_open_at(p_shop, service_end - interval '1 second')
    or appt_in_break(p_shop, p_at, least(service_end, day_boundary))
    or (service_end > day_boundary and appt_in_break(p_shop, day_boundary, service_end)) then
    return 'unavailable';
  end if;

  select coalesce(array_agg(c.id) filter (
    where coalesce(bp.active, true)
      and not coalesce(cairo_dow(p_at) = any(bp.days_off), false)
      and not coalesce(cairo_dow(service_end - interval '1 second') = any(bp.days_off), false)
      and (c.status <> 'off' or (c.off_reason = 'break' and start_day > today))
  ), '{}'), count(*) into eligible, capacity
  from chairs c left join barber_profiles bp on bp.chair_id = c.id where c.shop_id = p_shop;

  capacity := case when capacity = 0 then 1 else cardinality(eligible) end;
  if capacity = 0 or exists (select 1 from unnest(p_workers) worker where worker is not null and not (worker = any(eligible))) then
    return 'unavailable';
  end if;
  select count(worker), count(distinct worker) into selected_count, distinct_count from unnest(p_workers) worker;
  if selected_count <> distinct_count or exists (
      select 1 from unnest(p_workers, p_minutes) as member(worker, minutes)
      join tickets t on coalesce(t.chair_id, t.preferred_chair_id) = member.worker
      where t.shop_id = p_shop
        and t.status in ('requested', 'booked', 'queued', 'called', 'serving')
        and (p_skip is null or t.group_id is distinct from p_skip)
        and t.scheduled_at < p_at + make_interval(mins => appt_minutes(member.minutes))
        and t.scheduled_at + make_interval(mins => appt_minutes(t.duration_min)) > p_at
    ) then return 'worker_full'; end if;
  if appt_load(p_shop, p_at, reserved_end, p_skip) + cardinality(p_workers) > capacity then
    return 'full';
  end if;
  return 'available';
end $$;

create function customer_slot_starts(p_shop uuid, p_day date) returns setof timestamptz
language sql stable security definer set search_path = public as $$
  with bounds as (
    select p_day::timestamp at time zone 'Africa/Cairo' as start_at,
      (p_day + 1)::timestamp at time zone 'Africa/Cairo' as end_at
  )
  select at from (
    select at from bounds
      cross join lateral generate_series(start_at, end_at - interval '1 second', interval '30 minutes') at
    union
    select appt_start(t.scheduled_at + make_interval(mins => appt_minutes(t.duration_min)) + interval '4 minutes 59 seconds')
      from tickets t, bounds
      where t.shop_id = p_shop and t.status in ('requested', 'booked', 'queued', 'called', 'serving')
        and t.scheduled_at >= start_at - interval '12 hours' and t.scheduled_at < end_at
  ) starts, bounds
  where starts.at >= start_at and starts.at < end_at
$$;

create function shop_customer_slots(p_shop uuid, p_day date, p_minutes int[], p_workers uuid[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Africa/Cairo')::date;
  last_day date;
  search_day date;
  slots jsonb;
  next_at timestamptz;
begin
  select ((now() + make_interval(days => book_ahead_days)) at time zone 'Africa/Cairo')::date into last_day
    from shops where id = p_shop and shop_bookable(p_shop);
  if last_day is null or p_day is null or p_day < today or p_day > last_day
    or coalesce(cardinality(p_workers), 0) not between 1 and 5
    or cardinality(p_minutes) is distinct from cardinality(p_workers)
    or exists (select 1 from unnest(p_minutes) minutes where minutes is null or minutes < 1) then
    return jsonb_build_object('slots', '[]'::jsonb, 'next', null);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('at', at, 'state', case when state = 'worker_full' then 'full' else state end)
    order by at), '[]'::jsonb) into slots
  from (select at, customer_slot_state(p_shop, at, p_minutes, p_workers) as state
    from customer_slot_starts(p_shop, p_day) at) day_slots;
  if not (slots @> '[{"state":"available"}]'::jsonb) then
    search_day := p_day + 1;
    while search_day <= last_day loop
      select at into next_at from customer_slot_starts(p_shop, search_day) at
        where customer_slot_state(p_shop, at, p_minutes, p_workers) = 'available'
        order by at limit 1;
      exit when next_at is not null;
      search_day := search_day + 1;
    end loop;
  end if;
  return jsonb_build_object('slots', slots, 'next', next_at);
end $$;
revoke all on function customer_slot_state(uuid, timestamptz, int[], uuid[], uuid),
  customer_slot_starts(uuid, date), shop_customer_slots(uuid, date, int[], uuid[]) from public, anon, authenticated;
grant execute on function shop_customer_slots(uuid, date, int[], uuid[]) to anon, authenticated;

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
      price := price + svc_price(s, k);
    end loop;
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
