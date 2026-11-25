-- Appointments hold the chair for as long as the service takes.
-- Before: half-hour slots, and an appointment held only its own half hour whatever its services took,
-- so a 60-minute booking at 12:00 left 12:30 open, and 12:05 fit next to 12:00.
-- Now: an appointment holds a chair from its start for its services' minutes (30 if none) plus 5
-- minutes to get ready, and a shop never has more appointments at the same moment than chairs.
-- Start times: every half hour, and right after each booking ends (12:00 + 30 + 5 → 12:35).

-- minutes an appointment holds a chair: its services (30 if none) + 5 to get ready
create or replace function appt_minutes(p_dur int) returns int language sql immutable as $$
  select (case when coalesce(p_dur, 0) <= 0 then 30 else least(p_dur, 600) end) + 5
$$;

-- a start time on the 5-minute grid (12:07 → 12:05)
create or replace function appt_start(p_at timestamptz) returns timestamptz language sql immutable as $$
  select date_trunc('minute', p_at) - make_interval(mins => (extract(minute from p_at)::int % 5))
$$;

-- the most appointments holding a chair at the same moment between p_from and p_to (p_skip: a group to leave out)
create or replace function appt_load(p_shop uuid, p_from timestamptz, p_to timestamptz, p_skip uuid default null) returns int
language sql stable security definer set search_path = public as $$
  with h as (
    select scheduled_at as s, scheduled_at + make_interval(mins => appt_minutes(duration_min)) as e
    from tickets
    where shop_id = p_shop and scheduled_at is not null
      and status in ('requested', 'booked', 'queued', 'called', 'serving')
      and (p_skip is null or group_id is distinct from p_skip)
      and scheduled_at < p_to and scheduled_at + make_interval(mins => appt_minutes(duration_min)) > p_from
  ), pts as (select p_from as p union select s from h where s > p_from)
  select coalesce(max((select count(*) from h where h.s <= pts.p and h.e > pts.p)), 0)::int from pts
$$;

-- Free places per start time on one day (Cairo), for p_minutes of services (30 if not chosen yet).
drop function if exists shop_slots(uuid, date);
create or replace function shop_slots(p_shop uuid, p_day date, p_minutes int default 30) returns jsonb
language sql stable security definer set search_path = public as $$
  with cap as (select greatest(count(*), 1)::int as n from chairs where shop_id = p_shop),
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
  from starts s, cap, need, day
  where s.at >= day.a and s.at < day.z
    and s.at >= now() + interval '30 minutes' and s.at <= now() + interval '14 days'
    and shop_open_at(p_shop, s.at)
$$;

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
  if not shop_bookable(p_shop) then raise exception 'المحل ده مش بياخد حجوزات من احلقلي دلوقتي.' using errcode = 'P0001'; end if;
  n := jsonb_array_length(p_members);
  if p_at is null then
    if not s.is_open then raise exception 'المحل مقفول دلوقتي. تقدر تختار ميعاد بعدين.' using errcode = 'P0001'; end if;
  else
    slot := appt_start(p_at);
    if slot < now() + interval '30 minutes' or slot > now() + interval '14 days' then
      raise exception 'اختار ميعاد بعد نص ساعة على الأقل، وفي خلال أسبوعين.' using errcode = 'P0001';
    end if;
    -- an appointment holds a chair for its services (30 min if none) + 5 minutes, and the shop never
    -- has more people at the same moment than chairs (the longest member's services set the length)
    select greatest(count(*), 1) into cap from chairs where shop_id = p_shop;
    select appt_minutes(max(d)) into need from (
      select (select coalesce(sum(c.duration_min), 0) from service_catalog c
              where c.key in (select distinct x from jsonb_array_elements_text(mm.value) x))::int as d
      from jsonb_array_elements(p_members) mm where jsonb_typeof(mm.value) = 'array') q;
    if appt_load(p_shop, slot, slot + make_interval(mins => need)) + n > cap then
      raise exception 'الميعاد ده اتملى. اختار ساعة تانية.' using errcode = 'P0001', hint = 'slot_full';
    end if;
  end if;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
  end if;
  for m in select value from jsonb_array_elements(p_members) loop
    i := i + 1;
    if jsonb_typeof(m) <> 'array' or jsonb_array_length(m) = 0 then raise exception 'اختار خدمة لكل فرد.' using errcode = 'P0001'; end if;
    select array_agg(distinct x) into keys from jsonb_array_elements_text(m) x;
    dur := 0; price := 0;
    foreach k in array keys loop
      if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
      dur := dur + (select duration_min from service_catalog where key = k);
      price := price + svc_price(s, k);
    end loop;
    insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, phone, source, services,
                         duration_min, price, preferred_chair_id, queue_pos, travel_mode, travel_min, checked_in, status, requested_at, scheduled_at)
    values (p_shop, u, grp, i, n, null,
            case when n > 1 then p.full_name || ' · فرد ' || i else p.full_name end, p.phone, 'app', keys,
            dur, price, p_pref_chair, null, p_mode, greatest(0, least(240, p_travel_min)), false, 'requested', now(), slot)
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

do $$
declare f text;
begin
  foreach f in array array['appt_load(uuid, timestamptz, timestamptz, uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
