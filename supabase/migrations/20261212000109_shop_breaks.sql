-- U-2.1: daily breaks («غدا ٣–٤», «صلاة الجمعة ١٢–٢»). No appointment may start or run into one;
-- the booking screen doesn't offer those times. Times are Cairo local, per weekday (0 = Sunday).
create table if not exists shop_breaks (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  dow smallint not null check (dow between 0 and 6),
  starts time not null,
  ends time not null check (ends > starts),
  label text not null default '' check (length(label) <= 30)
);
create index if not exists shop_breaks_shop on shop_breaks (shop_id, dow);
alter table shop_breaks enable row level security;

-- does [p_from, p_to) touch a break that day?
create or replace function appt_in_break(p_shop uuid, p_from timestamptz, p_to timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from shop_breaks b
    where b.shop_id = p_shop and b.dow = cairo_dow(p_from)
      and (p_from at time zone 'Africa/Cairo')::time < b.ends
      and (case when (p_to at time zone 'Africa/Cairo')::date > (p_from at time zone 'Africa/Cairo')::date then time '23:59:59'
                else (p_to at time zone 'Africa/Cairo')::time end) > b.starts)
$$;

-- the owner replaces the shop's breaks: [{dow, starts, ends, label}], up to 3 a day
create or replace function shop_breaks_set(p_shop uuid, p_breaks jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare b jsonb;
begin
  perform require_owner(p_shop);
  if p_breaks is null or jsonb_typeof(p_breaks) <> 'array' or jsonb_array_length(p_breaks) > 21 then
    raise exception 'أوقات الراحة مش مظبوطة.' using errcode = 'P0001';
  end if;
  delete from shop_breaks where shop_id = p_shop;
  for b in select value from jsonb_array_elements(p_breaks) loop
    if (b->>'dow')::int not between 0 and 6 or (b->>'starts') is null or (b->>'ends') is null then
      raise exception 'أوقات الراحة مش مظبوطة.' using errcode = 'P0001';
    end if;
    if (b->>'ends')::time <= (b->>'starts')::time then
      raise exception 'وقت الراحة لازم يخلص بعد ما يبدأ.' using errcode = 'P0001', hint = 'break_order';
    end if;
    insert into shop_breaks (shop_id, dow, starts, ends, label)
    values (p_shop, (b->>'dow')::smallint, (b->>'starts')::time, (b->>'ends')::time, left(trim(coalesce(b->>'label', '')), 30));
  end loop;
  if exists (select dow from shop_breaks where shop_id = p_shop group by dow having count(*) > 3) then
    raise exception 'لحد ٣ أوقات راحة في اليوم.' using errcode = 'P0001';
  end if;
end $$;

-- staff and the shop page read them
create or replace function shop_breaks_get(p_shop uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('dow', dow, 'starts', to_char(starts, 'HH24:MI'), 'ends', to_char(ends, 'HH24:MI'), 'label', label)
                            order by dow, starts), '[]'::jsonb)
  from shop_breaks where shop_id = p_shop
$$;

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
    and not appt_in_break(p_shop, s.at, s.at + make_interval(mins => need.m - 5))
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

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function appt_in_break(uuid, timestamptz, timestamptz) from public, anon, authenticated;
    revoke all on function shop_breaks_set(uuid, jsonb) from public, anon;
    grant execute on function shop_breaks_set(uuid, jsonb) to authenticated;
  end if;
end $$;
