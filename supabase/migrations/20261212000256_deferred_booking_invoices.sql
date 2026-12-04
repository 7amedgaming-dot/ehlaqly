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
    if reward and cardinality(t.services) > 0 then
      disc := least(t.price, loyalty_gift(t.shop_id, least(t.price, coalesce(svc_price(s, t.services[1]), 0))));
    end if;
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

-- Preserve the loyalty gift earned at completion even if settings change before invoicing.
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
        st acc_settings; free_hand boolean; pr2 int; ld int; ldsum int := 0; wk text; overrides jsonb := '[]'::jsonb;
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
    select coalesce(sum(svc_price(s, k)), 0) into cur_sum from unnest(left_keys) k;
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
      pr := svc_price(s, it->>'key');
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

-- Keep the previous dashboard response for older clients, with the same POS access as the new list.
create or replace function shop_dashboard(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Africa/Cairo')::date; sales jsonb;
begin
  perform require_staff(p_shop);
  sales := shop_sales_report(p_shop, d, d);
  return jsonb_build_object(
    'day', d,
    'sales', sales,
    'bookings', (select count(*) from tickets t where t.shop_id = p_shop and t.source = 'app'
                   and t.status in ('booked', 'queued', 'called', 'serving', 'done', 'paid')
                   and (coalesce(t.scheduled_at, t.created_at) at time zone 'Africa/Cairo')::date = d),
    'served', (sales->>'invoices')::int + (select count(*) from tickets t where t.shop_id = p_shop and t.status in ('done', 'paid')
                   and t.finished_at is not null and (t.finished_at at time zone 'Africa/Cairo')::date = d
                   and not exists (select 1 from receipts r where r.ticket_id = t.id and r.voided_at is null)),
    'waiting', (select count(*) from tickets t where t.shop_id = p_shop and t.status in ('queued', 'called')),
    'requests', (select count(*) from tickets t where t.shop_id = p_shop and t.status = 'requested'),
    'upcoming', coalesce((select jsonb_agg(x order by x->>'at') from (
        select jsonb_build_object('id', t.id, 'name', t.name, 'at', coalesce(t.scheduled_at, t.responded_at, t.created_at),
                                  'scheduled', t.scheduled_at is not null, 'status', t.status, 'no', t.no,
                                  'services', to_jsonb(t.services), 'price', t.price) x
        from tickets t where t.shop_id = p_shop and t.status in ('booked', 'queued', 'called', 'serving')
          and (t.scheduled_at is null or t.scheduled_at < (d + 1)::timestamp at time zone 'Africa/Cairo')
        order by coalesce(t.scheduled_at, t.created_at) limit 6) y), '[]'::jsonb),
    -- finished today with no live invoice: ready to open in the POS
    'unbilled', case when shop_has(p_shop, 'pos') and shop_can(p_shop, 'pos') then coalesce((select jsonb_agg(x order by x->>'at' desc) from (
        select jsonb_build_object('id', t.id, 'name', t.name, 'at', t.finished_at, 'no', t.no, 'status', t.status,
                                  'phone', coalesce(t.phone, (select p.phone from profiles p where p.id = t.customer_id)),
                                  'services', to_jsonb(t.services), 'price', t.price) x
        from tickets t where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null
          and (t.finished_at at time zone 'Africa/Cairo')::date = d
          and not exists (select 1 from receipts r where r.ticket_id = t.id and r.voided_at is null)
        order by t.finished_at desc limit 10) y), '[]'::jsonb) else '[]'::jsonb end,
    'free_slots', (select coalesce(sum((x->>'free')::int), 0) from jsonb_array_elements(shop_slots(p_shop, d)) x),
    'next_free', (select x->>'at' from jsonb_array_elements(shop_slots(p_shop, d)) x where (x->>'free')::int > 0 order by x->>'at' limit 1),
    'low_stock', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'stock', i.stock, 'kind', i.kind) order by i.stock)
                           from shop_items i where i.shop_id = p_shop and i.active and i.track_stock and i.stock <= i.low_stock), '[]'::jsonb));
end $$;
