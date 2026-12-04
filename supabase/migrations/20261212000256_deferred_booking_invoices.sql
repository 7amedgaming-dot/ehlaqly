-- R10.13: operational completion is separate from the shop's POS sale.
alter table tickets add column checkout_managed boolean not null default false;
grant select (checkout_managed) on tickets to authenticated;

create index tickets_unbilled_history on tickets (shop_id, finished_at desc, id desc)
where status in ('done', 'paid') and finished_at is not null;

create or replace function shop_close_ticket(p_ticket uuid, p_outcome text) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; s shops; disc int := 0; reward boolean;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  if p_outcome not in ('done', 'no_show', 'cancel', 'checkout') then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  s := lock_shop(t.shop_id);
  select * into t from tickets where id = p_ticket;
  if p_outcome = 'cancel' then
    if t.status <> 'booked' then return; end if;
    raise exception 'حدّث الصفحة واكتب سبب الإلغاء.' using errcode = 'P0001';
  end if;
  if t.status not in ('queued', 'called', 'serving') then return; end if;
  update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null where ticket_id = t.id;
  if p_outcome in ('done', 'checkout') then
    if p_outcome = 'checkout' then perform require_feature(t.shop_id, 'pos'); end if;
    reward := loyalty_free_next(t.shop_id, t.customer_id);
    if reward and cardinality(t.services) > 0 then disc := loyalty_gift(t.shop_id, least(t.price, coalesce(svc_price(s, t.services[1]), 0))); end if;
    if p_outcome = 'checkout' then
      update tickets set status = 'done', finished_at = now(), loyalty_reward = reward, pay_discount = disc,
        checkout_managed = true, pay_method = null, paid_total = null, chair_id = null where id = t.id;
    else
      update tickets set status = 'paid', finished_at = now(), loyalty_reward = reward, pay_method = 'cash',
        pay_discount = disc, paid_total = t.price - disc, chair_id = null where id = t.id;
    end if;
    perform notify_user(t.customer_id, t.shop_id, 'ok', 'نعيمًا!',
      case when disc > 0 then 'الزيارة دي عليها هدية كارت الولاء. قيّم المحل من الأبليكيشن.' else 'خلصت الحلاقة. قيّم المحل من الأبليكيشن.' end);
  else
    update tickets set status = 'no_show', chair_id = null where id = t.id;
    update profiles set no_shows = no_shows + 1 where id = t.customer_id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل سجلك غياب', 'الحجز اتلغى عشان مجتش.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

create or replace function book(p_shop uuid, p_members jsonb, p_pref_chair uuid default null,
                                p_mode text default 'walk', p_travel_min int default 10, p_request_id text default null,
                                p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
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
    select appt_minutes(max(d)) into need from (
      select (select coalesce(sum(svc_minutes(p_shop, x)), 0) from (select distinct x from jsonb_array_elements_text(member.services) x) xs)::int as d
      from jsonb_array_elements(p_members) mm
      cross join lateral (select case jsonb_typeof(mm.value)
        when 'array' then mm.value when 'object' then mm.value->'services' end as services) member
      where jsonb_typeof(member.services) = 'array') q;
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
    member_services := case when jsonb_typeof(m) = 'object' then m->'services' else m end;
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
                         duration_min, price, preferred_chair_id, queue_pos, travel_mode, travel_min, checked_in, status, requested_at, scheduled_at)
    values (p_shop, u, grp, i, n, null,
            case when n > 1 then p.full_name || ' · فرد ' || i else p.full_name end, p.phone, 'app', keys,
            case when dur > 0 then dur else 30 end, price, worker, null, p_mode, greatest(0, least(240, p_travel_min)), false, 'requested', now(), slot)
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

create or replace function pay(p_ticket uuid, p_method text, p_tip int default 0, p_stars int default 0,
                               p_tags text[] default '{}', p_comment text default '')
returns void language plpgsql security definer set search_path = public as $$
declare t tickets := my_ticket_locked(p_ticket); ps shop_pay_settings; s shops; disc int := 0; total int;
begin
  if t.checkout_managed then raise exception 'المحل هو اللي هيصدر الفاتورة للحجز ده.' using errcode = 'P0001'; end if;
  if t.status <> 'done' then raise exception 'الحلاقة لسه ما خلصتش.' using errcode = 'P0001'; end if;
  select * into ps from shop_pay_settings where shop_id = t.shop_id;
  -- The money goes straight to the shop: cash, or the shop's own numbers / card machine.
  if not (p_method = 'cash'
          or (p_method = 'vodafone_cash' and ps.vodafone is not null)
          or (p_method = 'instapay' and ps.instapay is not null)
          or (p_method = 'card' and (ps.card_pos or ps.gateway_ready))) then
    raise exception 'المحل ده مش بيقبل الطريقة دي. اختار طريقة تانية.' using errcode = 'P0001';
  end if;
  if p_tip not between 0 and 1000 then raise exception 'البقشيش مش مظبوط.' using errcode = 'P0001'; end if;
  if p_stars not between 0 and 5 then raise exception 'التقييم من 1 لـ 5.' using errcode = 'P0001'; end if;
  select * into s from shops where id = t.shop_id;
  -- Preserve the discount earned when the visit finished.
  disc := coalesce(t.pay_discount, 0);
  total := t.price - disc + p_tip;
  -- The customer says they paid; the shop confirms receiving it (shop_confirm_payment).
  update tickets set status = 'paid', pay_method = p_method, tip = p_tip, paid_total = total, pay_discount = disc, pay_confirmed = false
    where id = t.id;
  update profiles set points = points + round(total / 10.0)::int, visits = visits + 1 where id = t.customer_id;
  if p_stars > 0 then
    insert into reviews (ticket_id, shop_id, chair_id, customer_id, stars, tags, comment)
    values (t.id, t.shop_id, t.chair_id, t.customer_id, p_stars, coalesce(p_tags, '{}'), left(coalesce(p_comment, ''), 500));
    update shops set rating_avg = round(((rating_avg * rating_count) + p_stars) / (rating_count + 1), 2), rating_count = rating_count + 1
      where id = t.shop_id;
  end if;
  perform notify_user(s.owner_id, t.shop_id, 'info', format('%s بيقول دفع %s ج.م', t.name, total), 'أكّد إنك استلمت الفلوس من «المبيعات».');
end $$;

create or replace function shop_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb; owner_ boolean := shop_can(p_shop, 'money');
        mine boolean := not shop_can(p_shop, 'reports'); me chairs := my_chair(p_shop);   -- R26.5: own chair only
begin
  perform require_staff(p_shop);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  with sales as (
    select (r.created_at at time zone 'Africa/Cairo')::date as day, r.source, r.total as amount, r.items, nullif(r.barber, '') as barber
    from receipts r
    where r.shop_id = p_shop and r.voided_at is null and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
      and (not mine or r.barber = me.barber_name)
    union all
    select (t.finished_at at time zone 'Africa/Cairo')::date, case when t.source = 'app' then 'app' else 'street' end,
           coalesce(t.paid_total, t.price),
           (select coalesce(jsonb_agg(jsonb_build_object('key', k, 'name', c.name)), '[]'::jsonb)
              from unnest(t.services) k join service_catalog c on c.key = k),
           (select ch.barber_name from chairs ch where ch.id = coalesce(t.chair_id, t.preferred_chair_id))
    from tickets t
    where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null and not t.checkout_managed
      and (t.finished_at at time zone 'Africa/Cairo')::date between p_from and p_to
      and (not mine or coalesce(t.chair_id, t.preferred_chair_id) = me.id)
      -- any invoice, live or voided: the money is the live invoice's, or none if it was voided and not billed again
      and not exists (select 1 from receipts r where r.ticket_id = t.id)
  ), exp as (
    select category, sum(amount)::int a from shop_expenses where shop_id = p_shop and voided_at is null and day between p_from and p_to group by category
  )
  select jsonb_build_object(
    'customers', (select count(*) from sales),
    'income', (select coalesce(sum(amount), 0) from sales),
    'expenses', case when owner_ then (select coalesce(sum(a), 0) from exp) end,
    'profit', case when owner_ then (select coalesce(sum(amount), 0) from sales) - (select coalesce(sum(a), 0) from exp) end,
    'expense_by_category', case when owner_ then coalesce((select jsonb_object_agg(category, a) from exp), '{}'::jsonb) end,
    'no_shows', (select count(*) from tickets t where t.shop_id = p_shop and t.status = 'no_show'
                   and (coalesce(t.called_at, t.created_at) at time zone 'Africa/Cairo')::date between p_from and p_to
                   and (not mine or coalesce(t.chair_id, t.preferred_chair_id) = me.id)),
    'app_bookings', (select count(*) from tickets t where t.shop_id = p_shop and t.source = 'app'
                       and t.status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show')
                       and (t.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
                       and (not mine or coalesce(t.chair_id, t.preferred_chair_id) = me.id)),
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

create function shop_unbilled_history(p_shop uuid, p_before timestamptz default null, p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform require_shop_perm(p_shop, 'pos');
  perform require_feature(p_shop, 'pos');
  if (p_before is null) <> (p_before_id is null) then raise exception 'بيانات الصفحة ناقصة.' using errcode = 'P0001'; end if;
  return (
    with page as (
      select t.id, t.name, t.finished_at as at, t.no, t.services, t.price, t.pay_discount,
        coalesce(t.phone, (select p.phone from profiles p where p.id = t.customer_id)) as phone
      from tickets t
      where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null
        and (p_before is null or (t.finished_at, t.id) < (p_before, p_before_id))
        and not exists (select 1 from receipts r where r.ticket_id = t.id and r.voided_at is null)
      order by t.finished_at desc, t.id desc
      limit 26
    ), rows as (
      select * from page order by at desc, id desc limit 25
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.at desc, r.id desc) from rows r), '[]'::jsonb),
      'hasMore', (select count(*) > 25 from page)
    )
  );
end $$;

revoke all on function shop_unbilled_history(uuid, timestamptz, uuid) from public, anon;
grant execute on function shop_unbilled_history(uuid, timestamptz, uuid) to authenticated;
