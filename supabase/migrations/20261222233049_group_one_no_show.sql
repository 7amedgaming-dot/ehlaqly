-- Booking Rules V4, decision D2 (owner 2026-12-23): a missed booking counts once, however many people were in it.
-- This covers the 3-in-30-days stop and the count shops see next to a request. Stored counts need no repair: production had no missed group booking.

-- live version: 20261222221943_no_show_objections.sql
create or replace function no_show_pause_until(p_customer uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when count(distinct coalesce(t.group_id, t.id)) >= 3 then max(coalesce(called_at, created_at)) + interval '7 days' end
  from tickets t where customer_id = p_customer and status = 'no_show' and coalesce(called_at, created_at) > now() - interval '30 days'
    and not exists (select 1 from no_show_objections o where o.booking_id = coalesce(t.group_id, t.id) and o.accepted is distinct from false)
$$;

-- live version: 20261222034221_desk_role_checks.sql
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
      and not exists (select 1 from tickets o where o.group_id = t.group_id and o.id <> t.id and o.status = 'no_show');
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل سجلك غياب', 'الحجز اتلغى عشان مجتش.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

-- live version: 20261222132146_booking_status_log.sql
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
      and not exists (select 1 from tickets o where o.group_id = t.group_id and o.id <> t.id and o.status = 'no_show');
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'اتلغى دورك', 'مجتش مرتين في المهلة، فاتلغى الحجز.');
  end if;
end $$;

-- live version: 20261222221943_no_show_objections.sql
create or replace function admin_no_show_decide(p_booking uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare o no_show_objections; customer uuid; missed int; shop_name text;
begin
  if not platform_can('moderation') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_accept is null then raise exception 'اختار قبول أو رفض.' using errcode = 'P0001'; end if;
  select * into o from no_show_objections where booking_id = p_booking for update;
  if o.booking_id is null or o.accepted is not null then raise exception 'الاعتراض ده اتراجع بالفعل.' using errcode = 'P0001'; end if;
  select (array_agg(customer_id))[1], count(*) filter (where status = 'no_show') into customer, missed
    from tickets where group_id = p_booking or id = p_booking;
  if customer = auth.uid() then raise exception 'مينفعش تراجع اعتراضك بنفسك.' using errcode = 'P0001'; end if;
  update no_show_objections set accepted = p_accept, decided_at = now(), decided_by = auth.uid() where booking_id = p_booking;
  select name into shop_name from shops where id = o.shop_id;
  if p_accept then
    -- the count every shop sees next to his requests
    update profiles set no_shows = greatest(no_shows - least(missed, 1), 0) where id = customer;
    perform notify_user(customer, o.shop_id, 'ok', 'اعتراضك اتقبل', 'الغياب في ' || shop_name || ' مش محسوب عليك.');
  else
    perform notify_user(customer, o.shop_id, 'warn', 'اعتراضك اترفض', 'راجعنا الحجز في ' || shop_name || '، والغياب لسه محسوب.');
  end if;
end $$;
