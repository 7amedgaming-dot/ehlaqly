-- Booking Rules V4, decision D3 (owner 2026-12-23): a no-show recorded before its time does not count on the customer.
-- «Early» is what booking_status_log already records: before the appointment (or the call) plus the shop's grace minutes, or never called.
-- A no-show from before the log (2026-12-22) keeps counting: nobody knows when it was recorded. The booking itself stays as the shop recorded it.

-- Internal: no log row (a desk booking, or older than the log) means it counts.
create function no_show_counted(p_ticket uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce((select early from booking_status_log where ticket_id = p_ticket and to_status = 'no_show' order by id desc limit 1), false)
$$;
revoke execute on function no_show_counted(uuid) from public, anon, authenticated;

-- live version: 20261222233049_group_one_no_show.sql
create or replace function no_show_pause_until(p_customer uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when count(distinct coalesce(t.group_id, t.id)) >= 3 then max(coalesce(called_at, created_at)) + interval '7 days' end
  from tickets t where customer_id = p_customer and status = 'no_show' and coalesce(called_at, created_at) > now() - interval '30 days'
    and no_show_counted(t.id)
    and not exists (select 1 from no_show_objections o where o.booking_id = coalesce(t.group_id, t.id) and o.accepted is distinct from false)
$$;

-- live version: 20261222233049_group_one_no_show.sql
create or replace function shop_close_ticket(p_ticket uuid, p_outcome text) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; s shops; disc int := 0; reward boolean;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  if not shop_can(t.shop_id, 'queue') then perform require_shop_perm(t.shop_id, 'pos'); end if;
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
    if p_outcome = 'checkout' or t.checkout_managed then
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
    update profiles set no_shows = no_shows + 1 where id = t.customer_id
      and no_show_counted(t.id)
      and not exists (select 1 from tickets o where o.group_id = t.group_id and o.id <> t.id and o.status = 'no_show' and no_show_counted(o.id));
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل سجلك غياب', 'الحجز اتلغى عشان مجتش.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

-- live version: 20261222233049_group_one_no_show.sql
create or replace function expire_grace(p_chair uuid, p_now timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs; t tickets;
begin
  select * into c from chairs where id = p_chair;
  select * into t from tickets where id = c.ticket_id;
  update chairs set status = 'free', ticket_id = null, grace_until = null where id = c.id;
  if t.id is null then return; end if;
  if not t.grace_used
     or p_now < t.scheduled_at + (select make_interval(mins => grace_minutes) from shops where id = t.shop_id) then
    update tickets set status = 'queued', grace_used = true, chair_id = null, called_at = null,
      queue_pos = (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = t.shop_id)
      where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'فاتك الدور', 'عدّت المهلة ومجتش، فرجعناك آخر الدور. أول ما توصل دوس «وصلت المحل».');
  else
    update tickets set status = 'no_show', chair_id = null where id = t.id;
    update profiles set no_shows = no_shows + 1 where id = t.customer_id
      and no_show_counted(t.id)
      and not exists (select 1 from tickets o where o.group_id = t.group_id and o.id <> t.id and o.status = 'no_show' and no_show_counted(o.id));
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'اتلغى دورك', 'مجتش مرتين في المهلة، فاتلغى الحجز.');
  end if;
end $$;

-- One more column, so the function is dropped first. Nothing outside the two functions below calls it.
drop function my_missed_booking(uuid);
-- live version: 20261222221943_no_show_objections.sql
create function my_missed_booking(p_booking uuid) returns table (shop_id uuid, missed_at timestamptz, counted boolean)
language sql stable security definer set search_path = public as $$
  select t.shop_id, coalesce((select max(l.at) from booking_status_log l where l.booking_id = p_booking and l.to_status = 'no_show'),
                             max(greatest(t.called_at, t.scheduled_at, t.created_at))),
    bool_or(no_show_counted(t.id))
  from tickets t where (t.group_id = p_booking or t.id = p_booking) and t.customer_id = auth.uid() and t.source = 'app' and t.status = 'no_show'
  group by t.shop_id
$$;
revoke execute on function my_missed_booking(uuid) from public, anon, authenticated;

-- A missed booking that does not count needs no objection.
-- live version: 20261222221943_no_show_objections.sql
create or replace function my_no_show_objection(p_booking uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare m record; o no_show_objections;
begin
  perform require_user();
  select * into m from my_missed_booking(p_booking);
  if m.shop_id is null then return null; end if;
  select * into o from no_show_objections where booking_id = p_booking;
  return case when o.booking_id is null then case when not m.counted then 'early' when m.missed_at > now() - interval '14 days' then 'can' else 'late' end
              when o.accepted is null then 'open' when o.accepted then 'accepted' else 'rejected' end;
end $$;

-- live version: 20261222221943_no_show_objections.sql
create or replace function no_show_object(p_booking uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  perform require_user();
  if coalesce(p_reason, '') not in ('came', 'closed', 'changed', 'technical') then
    raise exception 'اختار سبب الاعتراض.' using errcode = 'P0001';
  end if;
  select * into m from my_missed_booking(p_booking);
  if m.shop_id is null then raise exception 'الحجز ده مش مسجّل غياب عليك.' using errcode = 'P0001'; end if;
  if not m.counted then raise exception 'الغياب ده مش محسوب عليك.' using errcode = 'P0001'; end if;
  if m.missed_at <= now() - interval '14 days' then raise exception 'الاعتراض متاح لحد 14 يوم من الحجز.' using errcode = 'P0001'; end if;
  -- a second tap changes nothing
  insert into no_show_objections (booking_id, shop_id, reason) values (p_booking, m.shop_id, p_reason) on conflict do nothing;
end $$;
