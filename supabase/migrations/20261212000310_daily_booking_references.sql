-- Public booking references are per customer booking group, independent of queue turns.
alter table tickets add column booking_no smallint, add column booking_day date,
  add constraint tickets_booking_number_check check (
    (booking_no is null and booking_day is null) or
    (booking_no is not null and booking_no between 1 and 999 and booking_day is not null and group_id is not null)
  );
grant select (booking_no) on tickets to authenticated;
create unique index tickets_booking_day_number on tickets (shop_id, booking_day, booking_no)
  where group_index = 1 and booking_no is not null;
create index tickets_active_booking_number on tickets (shop_id, booking_no)
  where booking_no is not null and status in ('requested', 'booked', 'queued', 'called', 'serving');

create table shop_booking_daily_counters (
  shop_id uuid not null references shops(id) on delete cascade,
  day date not null,
  last_no smallint not null check (last_no between 1 and 999),
  primary key (shop_id, day)
);
alter table shop_booking_daily_counters enable row level security;
revoke all on shop_booking_daily_counters from public, anon, authenticated;

create function reserve_booking_number(p_shop uuid, p_day date) returns int
language plpgsql security definer set search_path = public as $$
declare
  last_number int;
  next_number int;
begin
  -- Share the same shop lock as book, including the write of all group members.
  perform lock_shop(p_shop);
  select last_no into last_number from shop_booking_daily_counters where shop_id = p_shop and day = p_day;
  select candidate into next_number
  from generate_series(coalesce(last_number, 0) + 1, 999) candidate
  where not exists (
    select 1 from tickets where shop_id = p_shop and booking_no = candidate
      and status in ('requested', 'booked', 'queued', 'called', 'serving')
  )
  order by candidate
  limit 1;
  if next_number is null then
    raise exception 'كل أرقام الحجز المتاحة للمحل مستخدمة دلوقتي.' using errcode = 'P0001', hint = 'booking_number_full';
  end if;
  insert into shop_booking_daily_counters(shop_id, day, last_no) values (p_shop, p_day, next_number)
  on conflict (shop_id, day) do update set last_no = excluded.last_no;
  return next_number;
end $$;
revoke all on function reserve_booking_number(uuid, date) from public, anon, authenticated;

create or replace function book(p_shop uuid, p_members jsonb, p_pref_chair uuid default null,
                                p_mode text default 'walk', p_travel_min int default 10, p_request_id text default null,
                                p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  booking_day date := (now() at time zone 'Africa/Cairo')::date; booking_number int;
  u uuid := require_user(); p profiles; s shops; grp uuid := gen_random_uuid();
  m jsonb; k text; keys text[]; dur int; price int; n int; i int := 0; t tickets; out_ids uuid[] := '{}';
  member_services jsonb; worker uuid; own_workers uuid[];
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
    -- an appointment holds a chair for its services (30 min if none) + 5 minutes, and the shop never
    -- has more people at the same moment than chairs (the longest member's services set the length)
    select greatest(count(*), 1) into cap from chairs where shop_id = p_shop;
    select max(appt_minutes(d)) into need from (
      select (select coalesce(sum(svc_minutes(p_shop, x)), 0) from (select distinct x from jsonb_array_elements_text(member.services) x) xs)::int as d
      from jsonb_array_elements(p_members) mm
      cross join lateral (select case jsonb_typeof(mm.value)
        when 'array' then mm.value when 'object' then coalesce(mm.value->'services', '[]'::jsonb) end as services) member
      where jsonb_typeof(member.services) = 'array') q;
    need := coalesce(need, appt_minutes(0));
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
    -- lock_shop serializes reservations. Earlier members of this request count too.
    if jsonb_typeof(m) = 'object' and slot is not null and worker is not null and exists (
      select 1 from tickets booked where booked.shop_id = p_shop
        and coalesce(booked.chair_id, booked.preferred_chair_id) = worker
        and booked.status in ('requested', 'booked', 'queued', 'called', 'serving')
        and booked.scheduled_at < slot + make_interval(mins => appt_minutes(dur))
        and booked.scheduled_at + make_interval(mins => appt_minutes(booked.duration_min)) > slot
    ) then
      raise exception 'الحلاق ده عنده حجز في الميعاد ده.' using errcode = 'P0001', hint = 'slot_full';
    end if;
    insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, phone, source, services,
                         duration_min, price, preferred_chair_id, queue_pos, travel_mode, travel_min, checked_in, status, requested_at, scheduled_at, checkout_managed, booking_no, booking_day)
    values (p_shop, u, grp, i, n, null,
            case when n > 1 then p.full_name || ' · فرد ' || i else p.full_name end, p.phone, 'app', keys,
            case when dur > 0 then dur else 30 end, price, worker, null, p_mode, greatest(0, least(240, p_travel_min)), false, 'requested', now(), slot, cardinality(keys) = 0, booking_number, booking_day)
    returning * into t;
    out_ids := out_ids || t.id;
  end loop;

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

create or replace function shop_requests(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(r order by r->>'requested_at') from (
      select jsonb_build_object('request_id', t.group_id, 'booking_no', max(t.booking_no), 'name', min(p.full_name), 'people', count(*),
                                'requested_at', min(t.requested_at), 'scheduled_at', min(t.scheduled_at), 'proposed_at', min(t.proposed_at),
                                'price', sum(t.price), 'duration_min', sum(t.duration_min),
                                'no_shows', coalesce(max(p.no_shows), 0),
                                'visits', visits_at(p_shop, (array_agg(t.customer_id))[1]),
                                'free_visit', loyalty_free_next(p_shop, (array_agg(t.customer_id))[1]),
                                'members', jsonb_agg(jsonb_build_object('services', to_jsonb(t.services), 'price', t.price,
                                                                        'style', t.style, 'note', t.style_note) order by t.group_index)) as r
      from tickets t left join profiles p on p.id = t.customer_id
      where t.shop_id = p_shop and t.status = 'requested'
      group by t.group_id) x), '[]'::jsonb);
end $$;

create or replace function shop_accepted(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'group_id', t.group_id, 'no', t.no, 'booking_no', t.booking_no, 'name', t.name, 'phone', coalesce(p.phone, t.phone),
                                        'services', to_jsonb(t.services), 'price', t.price, 'status', t.status,
                                        'scheduled_at', t.scheduled_at, 'accepted_at', t.responded_at,
                                        'style', t.style, 'note', t.style_note,
                                        'free_visit', coalesce(t.group_index, 1) = 1 and loyalty_free_next(t.shop_id, t.customer_id))
                     order by (t.status = 'booked'), coalesce(t.scheduled_at, t.responded_at), t.queue_pos)
    from tickets t left join profiles p on p.id = t.customer_id
    where t.shop_id = p_shop and t.status in ('booked', 'queued', 'called', 'serving')), '[]'::jsonb);
end $$;

create or replace function my_bookings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(b order by (b->>'sort_at') desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'request_id', t.group_id, 'booking_no', max(t.booking_no),
      'shop', s.name, 'slug', s.slug, 'area', s.area,
      'people', count(*),
      'status', (array_agg(t.status order by t.group_index))[1],
      'tab', case
        when bool_or(t.status in ('serving')) then 'in_progress'
        when bool_or(t.status in ('requested', 'booked', 'queued', 'called')) then 'upcoming'
        when bool_or(t.status in ('done', 'paid')) then 'completed'
        else 'cancelled' end,
      'numbers', coalesce(jsonb_agg(t.no order by t.group_index) filter (where t.no is not null and t.no > 0 and t.status in ('queued', 'called', 'serving', 'done', 'paid')), '[]'::jsonb),
      'services', jsonb_agg(to_jsonb(t.services) order by t.group_index),
      'styles', jsonb_agg(t.style order by t.group_index),
      'barber', (select ch.barber_name from chairs ch where ch.id = (array_agg(coalesce(t.chair_id, t.preferred_chair_id)))[1]),
      'price', sum(t.price),
      'scheduled_at', min(t.scheduled_at),
      'requested_at', min(coalesce(t.requested_at, t.created_at)),
      'finished_at', max(t.finished_at),
      'reject_reason', max(t.reject_reason),
      'sort_at', coalesce(min(t.scheduled_at), min(coalesce(t.requested_at, t.created_at)))
    ) as b
    from tickets t join shops s on s.id = t.shop_id
    where t.customer_id = auth.uid() and t.group_id is not null
    group by t.group_id, s.name, s.slug, s.area
    order by min(coalesce(t.requested_at, t.created_at)) desc
    limit 100) x
$$;

create or replace function admin_bookings(
  p_status text default null, p_reference uuid default null,
  p_before_at timestamptz default null, p_before_id uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('bookings.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'طلب الصفحة مش مظبوط.' using errcode = '22023';
  end if;
  return (
    with page as (
      select t.id, t.group_id, t.no, t.booking_no, s.name as shop, t.source, t.status, t.created_at, t.scheduled_at
      from tickets t join shops s on s.id = t.shop_id
      where (p_status is null or t.status = p_status)
        and (p_reference is null or t.id = p_reference or t.group_id = p_reference)
        and (p_before_at is null or (t.created_at, t.id) < (p_before_at, p_before_id))
      order by t.created_at desc, t.id desc
      limit 51
    )
    select jsonb_build_object(
      'items', (select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id desc), '[]'::jsonb)
                from (select * from page order by created_at desc, id desc limit 50) p),
      'hasMore', (select count(*) > 50 from page)
    )
  );
end $$;
