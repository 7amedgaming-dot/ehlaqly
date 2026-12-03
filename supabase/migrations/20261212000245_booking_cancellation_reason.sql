-- R10.10: enforce the same reason on booked and queued staff cancellations.

create or replace function shop_queue_cancel(p_ticket uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; why text := nullif(left(trim(coalesce(p_reason, '')), 200), '');
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  if why is null then raise exception 'اكتب سبب الإلغاء.' using errcode = 'P0001'; end if;
  perform lock_shop(t.shop_id);
  select * into t from tickets where id = p_ticket;
  if t.status = 'cancelled' then return; end if;
  if t.status not in ('queued', 'called', 'booked') then
    raise exception 'مينفعش تلغي الحجز بعد بدء الخدمة.' using errcode = 'P0001';
  end if;
  update tickets set status = 'cancelled', chair_id = null, reject_reason = why, responded_at = coalesce(responded_at, now()) where id = t.id;
  update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null where ticket_id = t.id;
  if t.customer_id is not null then
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل لغى دورك', 'السبب: ' || why);
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

create or replace function shop_close_ticket(p_ticket uuid, p_outcome text) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; s shops; disc int := 0; reward boolean;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  if p_outcome not in ('done', 'no_show', 'cancel') then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  s := lock_shop(t.shop_id);
  select * into t from tickets where id = p_ticket;
  if p_outcome = 'cancel' then
    if t.status <> 'booked' then return; end if;
    raise exception 'حدّث الصفحة واكتب سبب الإلغاء.' using errcode = 'P0001';
  end if;
  if t.status not in ('queued', 'called', 'serving') then return; end if;
  update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null where ticket_id = t.id;
  if p_outcome = 'done' then
    reward := loyalty_free_next(t.shop_id, t.customer_id);
    if reward and cardinality(t.services) > 0 then disc := least(t.price, coalesce(svc_price(s, t.services[1]), 0)); end if;
    update tickets set status = 'paid', finished_at = now(), loyalty_reward = reward, pay_method = 'cash', pay_discount = disc, paid_total = t.price - disc, chair_id = null
      where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'ok', 'نعيمًا!',
      case when disc > 0 then 'الحلاقة دي كانت ببلاش من كارت الولاء. قيّم المحل من الأبليكيشن.' else 'خلصت الحلاقة. قيّم المحل من الأبليكيشن.' end);
  else
    update tickets set status = 'no_show', chair_id = null where id = t.id;
    update profiles set no_shows = no_shows + 1 where id = t.customer_id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل سجلك غياب', 'الحجز اتلغى عشان مجتش.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

create or replace function cancel(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets := my_ticket_locked(p_ticket); cancelled_ids uuid[];
begin
  if t.status = 'cancelled' then return; end if;
  if t.status not in ('requested', 'booked', 'queued', 'called') then
    raise exception 'مينفعش تلغي الحجز بعد بدء الخدمة.' using errcode = 'P0001';
  end if;

  with cancelled as (
    update tickets set status = 'cancelled', chair_id = null, responded_at = coalesce(responded_at, now())
    where customer_id = t.customer_id and shop_id = t.shop_id
      and (id = t.id or group_id = t.group_id)
      and status in ('requested', 'booked', 'queued', 'called')
    returning id
  )
  select array_agg(id) into cancelled_ids from cancelled;
  update chairs set status = 'free', ticket_id = null, grace_until = null, ends_at = null
    where ticket_id = any(cancelled_ids);

  if t.status = 'booked' then
    perform notify_user((select owner_id from shops where id = t.shop_id), t.shop_id, 'warn', 'ميعاد اتلغى',
      format('%s لغى ميعاد %s.', t.name, to_char(t.scheduled_at at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI')));
  end if;
  if t.status in ('queued', 'called') then perform settle_shop(t.shop_id, now()); end if;
end $$;
