-- fix: duplicate reminders and small race fixes (refactor plan PR 2, audit 2026-12-11)
-- 1. The old «ميعادك قرّب» job (ehlaqly-reminders → reminders_tick, 20261121000000) still ran next to
--    booking_reminders_tick, sent a second reminder and ignored the admin «التذكيرات» switch. Unscheduled and dropped.
-- 2. requests_tick tells the customer «المحل ما ردش» only when its update really expired the request (a request the
--    shop accepted in the same moment gets only the acceptance).
-- 3. book's auto-accept falls back to a request only on a business refusal (P0001, e.g. the plan is full); any other
--    error is a real bug and fails the booking instead of showing as «الباقة خلصت».
-- 4. shop_team_add and the chairs_plan_limits trigger lock the shop row before counting, so two parallel adds can't
--    both pass the chair / staff limit.
-- 5. chairs are readable only for a visible shop, by its staff, or by the admin (was every chair of every shop).

-- ============================================================ 1. old reminder job
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$ select cron.unschedule(jobid) from cron.job where jobname = 'ehlaqly-reminders' $q$;
  end if;
end $$;
drop function if exists reminders_tick();

-- ============================================================ 2. requests_tick
-- live version from 20261212000400_booking_reminders_chat_arrival.sql
create or replace function requests_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; t record; no_ int; front int; nos int[];
begin
  for r in
    select group_id, min(customer_id::text)::uuid as cust, min(shop_id::text)::uuid as sid from tickets
    where status = 'requested'
      and ((proposed_at is null and scheduled_at is null and requested_at < now() - interval '10 minutes')
        or (proposed_at is null and scheduled_at is not null and (requested_at < now() - interval '10 minutes' or scheduled_at < now() + interval '15 minutes'))
        -- a time the shop proposed waits 30 minutes for the customer, and never past 15 minutes before it
        or (proposed_at is not null and (requested_at < now() - interval '30 minutes' or proposed_at < now() + interval '15 minutes')))
    group by group_id
  loop
    update tickets set status = 'expired', responded_at = now() where group_id = r.group_id and status = 'requested';
    -- accepted (or cancelled) in the same moment: nothing expired, so no «ما ردش»
    if found then
      perform notify_user(r.cust, r.sid, 'warn', 'المحل ما ردش على طلبك', 'جرّب تحجز في محل تاني قريب، أو اتصل بالمحل.');
      n := n + 1;
    end if;
  end loop;

  for r in
    select group_id, min(customer_id::text)::uuid as cust, min(shop_id::text)::uuid as sid from tickets
    where status = 'booked' and scheduled_at <= now() + interval '15 minutes' group by group_id
  loop
    perform lock_shop(r.sid);
    select coalesce(min(queue_pos), 1) into front from tickets where shop_id = r.sid and status = 'queued';
    nos := '{}';
    for t in select id, group_index from tickets where group_id = r.group_id and status = 'booked' order by group_index loop
      update shops set next_ticket_no = next_ticket_no + 1 where id = r.sid returning next_ticket_no - 1 into no_;
      -- appointments go ahead of walk-ins who are still waiting
      update tickets set status = 'queued', no = no_, queue_pos = front - 100 + t.group_index where id = t.id;
      nos := nos || no_;
    end loop;
    if not exists (select 1 from booking_reminders where group_id = r.group_id and audience = 'customer'
                   and status in ('scheduled', 'sent') and offset_min <= 20) then
      perform notify_user(r.cust, r.sid, 'bell', 'ميعادك قرّب',
        format('رقمك %s. اتحرك على المحل دلوقتي.', array_to_string(array(select '#' || x from unnest(nos) x), ' و')));
    end if;
    perform settle_shop(r.sid, now());
    n := n + 1;
  end loop;
  return n;
end $$;

-- ============================================================ 3. book: auto-accept
-- live version from 20261212000321_bookings_pause.sql; only a P0001 refusal leaves the booking as a request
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
  if shop_bookings_paused(p_shop) then
    raise exception 'المحل موقف الحجز من احلقلي شوية. تقدر تروح المحل على طول أو تحجز بعدين.' using errcode = 'P0001', hint = 'bookings_paused';
  end if;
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
end $$;

-- ============================================================ 4. chair limits under parallel adds
-- live version from 20261126000000_shop_growth.sql, the shop row locked before counting
create or replace function shop_team_add(p_shop uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  perform require_owner(p_shop);
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسم الحلاق.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = p_shop for update;
  if (select count(*) from chairs where shop_id = p_shop) >= 30 then raise exception 'أقصى عدد 30 كرسي.' using errcode = 'P0001'; end if;
  insert into chairs (shop_id, position, barber_name, status)
  values (p_shop, (select coalesce(max(position), -1) + 1 from chairs where shop_id = p_shop), trim(p_name), 'off')
  returning id into id_;
  return id_;
end $$;

-- live version from 20261212000127_plans_v2_system_tier.sql, the shop row locked before counting
create or replace function chairs_plan_limits() returns trigger
language plpgsql security definer set search_path = public as $$
declare pl plans; n int;
begin
  perform 1 from shops where id = new.shop_id for update;
  pl := shop_plan(new.shop_id);
  if tg_op = 'INSERT' and pl.max_chairs is not null then
    select count(*) into n from chairs where shop_id = new.shop_id;
    if n >= pl.max_chairs then
      raise exception '%', format('باقة «%s» فيها %s كرسي بس. رقّي الباقة عشان تزوّد.', pl.name, pl.max_chairs)
        using errcode = 'P0001', hint = 'plan_limit';
    end if;
  end if;
  if new.profile_id is not null and pl.max_staff is not null
     and (tg_op = 'INSERT' or old.profile_id is distinct from new.profile_id) then
    select count(*) into n from chairs where shop_id = new.shop_id and profile_id is not null and id <> new.id;
    if n >= pl.max_staff then
      raise exception '%', format('باقة «%s» فيها %s عامل بس. رقّي الباقة عشان تضيف عمال.', pl.name, pl.max_staff)
        using errcode = 'P0001', hint = 'plan_limit';
    end if;
  end if;
  return new;
end $$;

-- ============================================================ 5. chairs readable only where they should be
drop policy if exists chairs_read on chairs;
create policy chairs_read on chairs for select
  using (shop_visible(shop_id) or is_shop_staff(shop_id) or is_admin());
