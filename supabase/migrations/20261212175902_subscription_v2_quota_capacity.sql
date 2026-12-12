-- V2 monthly quota foundation. Existing shop_usage remains the authoritative
-- consumption counter and its row lock is retained. No commercial activation.
-- Proposed add-on prices are private draft records, not a checkout API.
create table subscription_v2.quota_addon_options (
  quantity integer primary key check(quantity>0),
  egp integer not null check(egp>0),
  state text not null default 'draft' check(state='draft')
);
insert into subscription_v2.quota_addon_options(quantity,egp)
values (10,100),(25,200),(50,350),(100,600),(250,1000),(500,1500);

-- No grant writer is exposed. Future payment settlement must link each unique
-- purchase to verified payment and an authorized branch before inserting.
-- Month is the existing Cairo calendar month, pending final policy approval.
-- Grants expire at month boundary; no rollover or automatic pooling.
create table subscription_v2.quota_credit_grants (
  purchase_id uuid primary key,
  shop_id uuid not null references public.shops(id) on delete cascade,
  quota_month text not null check(quota_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  quantity integer not null references subscription_v2.quota_addon_options(quantity),
  granted_at timestamptz not null default statement_timestamp(),
  check(quota_month=public.month_key(granted_at))
);
create index quota_credit_grants_shop_month on subscription_v2.quota_credit_grants(shop_id,quota_month);
create table subscription_v2.quota_alerts (
  shop_id uuid not null references public.shops(id) on delete cascade,
  quota_month text not null,
  threshold int not null check(threshold in (70,90,100)),
  created_at timestamptz not null default statement_timestamp(),
  primary key(shop_id,quota_month,threshold)
);
alter table subscription_v2.quota_addon_options enable row level security;
alter table subscription_v2.quota_credit_grants enable row level security;
alter table subscription_v2.quota_alerts enable row level security;
revoke all on subscription_v2.quota_addon_options,subscription_v2.quota_credit_grants,subscription_v2.quota_alerts
  from public,anon,authenticated,service_role;

create function subscription_v2.quota_capacity(p_shop uuid,p_at timestamptz)
returns bigint language sql stable security invoker set search_path=pg_catalog as $$
  select case when b.lim is null then null when b.lim<=0 then 0::bigint
    else b.lim::bigint + coalesce((select sum(g.quantity) from subscription_v2.quota_credit_grants g
      where g.shop_id=p_shop and g.quota_month=public.month_key(p_at)),0) end
  from (select public.ticket_limit(p_shop,p_at) as lim) b
$$;
create function subscription_v2.quota_available(p_shop uuid,p_n int,p_at timestamptz)
returns boolean language sql stable security invoker set search_path=pg_catalog as $$
  select p_n>0 and (c.cap is null or
    coalesce((select tickets from public.shop_usage where shop_id=p_shop and month=public.month_key(p_at)),0)::bigint+p_n<=c.cap)
  from (select subscription_v2.quota_capacity(p_shop,p_at) as cap)c
$$;
revoke all on function subscription_v2.quota_capacity(uuid,timestamptz),
  subscription_v2.quota_available(uuid,int,timestamptz) from public,anon,authenticated,service_role;

-- V2 uses the same locked usage row as the legacy path. No extra counters to
-- drift; consumption is base-first by arithmetic (used above base is extras).
-- All members of a group consume in one transaction, or none do.
-- Notifications are once per shop/calendar month/threshold; when crossing
-- multiple thresholds in one operation, record all and send only the highest.
create function subscription_v2.take_quota(p_shop uuid,p_n int,p_at timestamptz)
returns text language plpgsql security invoker set search_path=pg_catalog as $$
declare cap bigint; used int; next_used bigint; mk text:=public.month_key(p_at);
  crossed int; owner_ uuid;
begin
  if p_n<1 then return null; end if;
  insert into public.shop_usage(shop_id,month,tickets) values(p_shop,mk,0)
    on conflict(shop_id,month) do nothing;
  select tickets into used from public.shop_usage where shop_id=p_shop and month=mk for update;
  cap:=subscription_v2.quota_capacity(p_shop,p_at);
  next_used:=used::bigint+p_n;
  if cap is not null and next_used>cap then
    return 'رصيد حجوزات باقتك خلص أو مش كفاية للطلب. زوّد الرصيد أو رقّي الباقة من الاشتراك.';
  end if;
  if next_used>2147483647 then return 'رصيد حجوزات باقتك خلص.'; end if;
  update public.shop_usage set tickets=next_used::int where shop_id=p_shop and month=mk;
  if cap is not null and cap>0 then
    with added as (
      insert into subscription_v2.quota_alerts(shop_id,quota_month,threshold)
      select p_shop,mk,t from unnest(array[70,90,100]) t
      where used::numeric*100<cap::numeric*t and next_used::numeric*100>=cap::numeric*t
      on conflict do nothing returning threshold
    ) select max(threshold) into crossed from added;
    if crossed is not null then
      select owner_id into owner_ from public.shops where id=p_shop;
      perform public.notify_user(owner_,p_shop,case when crossed>=90 then 'warn' else 'info' end,
        case crossed when 100 then 'رصيد حجوزاتك خلص' when 90 then 'حجوزات باقتك قربت تخلص' else 'استهلاك حجوزات باقتك' end,
        format('استخدمت %s من %s حجز الشهر ده. تابع رصيدك من الاشتراك.',next_used,cap));
    end if;
  end if;
  return null;
end $$;
revoke all on function subscription_v2.take_quota(uuid,int,timestamptz) from public,anon,authenticated,service_role;

-- Retain exact legacy logic while OFF and the existing internal RPC ACL.
CREATE OR REPLACE FUNCTION public.take_tickets(p_shop uuid, p_n integer, p_now timestamp with time zone DEFAULT now())
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare lim int := ticket_limit(p_shop, p_now); used int; mk text := month_key(p_now); owner uuid;
begin
  if exists(select 1 from subscription_v2.release_gate where singleton and v2_enabled) then
    return subscription_v2.take_quota(p_shop,p_n,p_now);
  end if;
  if p_n < 1 then return null; end if;
  if lim = 0 then
    return 'اشتراك المحل في احلقلي خلص. الأدوار الحالية شغالة، بس مينفعش تضيف تذاكر جديدة قبل ما تجدد من «الاشتراك».';
  end if;
  insert into shop_usage (shop_id, month, tickets) values (p_shop, mk, 0) on conflict (shop_id, month) do nothing;
  select tickets into used from shop_usage where shop_id = p_shop and month = mk for update;
  if lim is not null and used + p_n > lim then
    return case when lim - used > 0
      then format('فاضل في باقتك %s تذكرة بس الشهر ده، والطلب محتاج %s. الأدوار الحالية شغالة، وتقدر ترقّي الباقة من «الاشتراك».', lim - used, p_n)
      else format('وصلت لحد باقتك الشهري (%s تذكرة). الأدوار الحالية شغالة، وتقدر ترقّي الباقة من «الاشتراك».', lim) end;
  end if;
  update shop_usage set tickets = tickets + p_n where shop_id = p_shop and month = mk;
  if lim is not null then
    select owner_id into owner from shops where id = p_shop;
    if used < lim and used + p_n >= lim then
      perform notify_user(owner, p_shop, 'warn', 'باقتك اتملت الشهر ده',
        format('استخدمت %s من %s تذكرة. الطلبات الجديدة مش هتتقبل غير لما ترقّي الباقة أو يبدأ الشهر الجديد.', used + p_n, lim));
    elsif used < lim * 0.9 and used + p_n >= lim * 0.9 then
      perform notify_user(owner, p_shop, 'warn', 'استخدمت 90% من باقتك',
        format('استخدمت %s من %s تذكرة الشهر ده. لما توصل للحد مش هتقدر تضيف تذاكر جديدة.', used + p_n, lim));
    elsif used < lim * 0.8 and used + p_n >= lim * 0.8 then
      perform notify_user(owner, p_shop, 'info', 'استخدمت 80% من باقتك', format('%s من %s تذكرة الشهر ده.', used + p_n, lim));
    end if;
  end if;
  return null;
end $function$
;

-- Refuse new online group requests if the group cannot fit, before inserting
-- tickets or reserving a booking number. Existing shop lock serializes callers;
-- acceptance still checks the counter atomically, pending requests not charged.
CREATE OR REPLACE FUNCTION public.book(p_shop uuid, p_members jsonb, p_pref_chair uuid DEFAULT NULL::uuid, p_mode text DEFAULT 'walk'::text, p_travel_min integer DEFAULT 10, p_request_id text DEFAULT NULL::text, p_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  if shop_bookings_paused(p_shop) then
    raise exception 'المحل موقف الحجز من احلقلي شوية. تقدر تروح المحل على طول أو تحجز بعدين.' using errcode = 'P0001', hint = 'bookings_paused';
  end if;
  n := jsonb_array_length(p_members);
  if exists(select 1 from subscription_v2.release_gate where singleton and v2_enabled)
    and not subscription_v2.quota_available(p_shop,n,now()) then
    raise exception 'الحجز الأونلاين غير متاح مؤقتًا في هذا المحل.' using errcode='P0001',hint='plan_limit';
  end if;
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
    exception when sqlstate 'P0001' then auto := false;   -- plan full (a business refusal): stays a request for the barber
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
end $function$
;
