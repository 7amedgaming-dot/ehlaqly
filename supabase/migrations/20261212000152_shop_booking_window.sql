-- Booking window per shop (master plan R10.4). Before: every shop took appointments from 30 minutes to
-- 14 days ahead. Now each shop sets both (owner, «إعدادات المحل»): the first bookable time 15 minutes – 12 hours
-- ahead, and the last one 1 – 60 days ahead. The defaults keep today's rule (30 minutes, 14 days).

alter table shops add column if not exists book_lead_min int not null default 30 check (book_lead_min between 15 and 720);
alter table shops add column if not exists book_ahead_days int not null default 14 check (book_ahead_days between 1 and 60);

/** Anyone: the shop's booking window, for the day picker. */
create or replace function shop_book_window(p_shop uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('lead_min', book_lead_min, 'ahead_days', book_ahead_days) from shops where id = p_shop and deleted_at is null
$$;

/** Owner: set the window. */
create or replace function shop_set_book_window(p_shop uuid, p_lead_min int, p_ahead_days int) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if p_lead_min is null or p_lead_min not between 15 and 720 then raise exception 'أقل وقت قبل الميعاد من ربع ساعة لـ ١٢ ساعة.' using errcode = 'P0001'; end if;
  if p_ahead_days is null or p_ahead_days not between 1 and 60 then raise exception 'الحجز قدّام من يوم لـ ٦٠ يوم.' using errcode = 'P0001'; end if;
  update shops set book_lead_min = p_lead_min, book_ahead_days = p_ahead_days where id = p_shop;
  return shop_book_window(p_shop);
end $$;

-- live version: 20261212000114_launch_booking_and_staff_guards; the shop's window instead of 30 min / 14 days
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
    -- a person may skip the services: the barber decides in the shop (30 minutes on the books, no price yet)
    if jsonb_typeof(m) <> 'array' then raise exception 'الخدمات مش مظبوطة.' using errcode = 'P0001'; end if;
    select coalesce(array_agg(distinct x), '{}') into keys from jsonb_array_elements_text(m) x;
    dur := 0; price := 0;
    foreach k in array keys loop
      if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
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

-- live version: 20261212000109_shop_breaks; the shop's window instead of 30 min / 14 days
create or replace function shop_slots(p_shop uuid, p_day date, p_minutes int default 30) returns jsonb
language sql stable security definer set search_path = public as $$
  with w as (select book_lead_min, book_ahead_days from shops where id = p_shop),
  cap as (select greatest(count(*), 1)::int as n from chairs where shop_id = p_shop),
  need as (select appt_minutes(p_minutes) as m),
  day as (select (p_day::timestamp at time zone 'Africa/Cairo') as a, ((p_day + 1)::timestamp at time zone 'Africa/Cairo') as z),
  starts as (
    select (p_day + make_interval(mins => m)) at time zone 'Africa/Cairo' as at from generate_series(0, 23 * 60 + 30, 30) m
    union
    -- right after each booking that day ends (rounded up to 5 minutes)
    select appt_start(t.scheduled_at + make_interval(mins => appt_minutes(t.duration_min)) + interval '4 minutes 59 seconds')
    from tickets t, day
    where t.shop_id = p_shop and t.scheduled_at is not null and t.status in ('requested', 'booked', 'queued', 'called', 'serving')
      and t.scheduled_at >= day.a - interval '12 hours' and t.scheduled_at < day.z
  )
  select coalesce(jsonb_agg(jsonb_build_object('at', s.at,
           'free', greatest(cap.n - appt_load(p_shop, s.at, s.at + make_interval(mins => need.m)), 0)) order by s.at), '[]'::jsonb)
  from starts s, cap, need, day, w
  where s.at >= day.a and s.at < day.z
    and s.at >= now() + make_interval(mins => w.book_lead_min) and s.at <= now() + make_interval(days => w.book_ahead_days)
    and shop_open_at(p_shop, s.at)
    and not appt_in_break(p_shop, s.at, s.at + make_interval(mins => need.m - 5))
$$;

do $$
begin
  revoke all on function shop_book_window(uuid) from public;
  revoke all on function shop_set_book_window(uuid, int, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant execute on function shop_book_window(uuid) to anon;
    revoke all on function shop_set_book_window(uuid, int, int) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function shop_book_window(uuid), shop_set_book_window(uuid, int, int) to authenticated;
  end if;
end $$;
