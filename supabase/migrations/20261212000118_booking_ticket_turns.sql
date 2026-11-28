-- Send a turn alert when a ticket is called, or when a checked-in customer goes straight to service.
create function ticket_turn_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare c chairs; body text;
begin
  if new.customer_id is null or new.status = old.status then return new; end if;
  if new.status = 'called' then
    select * into c from chairs where id = new.chair_id;
    body := case when c.grace_until is null then 'المحل بينادي عليك.' else
      format('الكرسي مستنيك عند %s. عندك %s دقيقة توصل.', c.barber_name,
        greatest(1, ceil(extract(epoch from c.grace_until - new.called_at) / 60))) end;
  elsif new.status = 'serving' and old.status = 'queued' then
    body := 'الكرسي جاهز وبدأ دورك.';
  else return new;
  end if;
  perform notify_user(new.customer_id, new.shop_id, 'bell', 'دورك جه!', body);
  return new;
end $$;
create trigger tickets_turn_alert after update of status on tickets
  for each row execute function ticket_turn_alert();

create table booking_near_alerts (group_id uuid primary key);
alter table booking_near_alerts enable row level security;

create function notify_booking_near(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
declare first_group uuid; following tickets;
begin
  select group_id into first_group from tickets where shop_id = p_shop and status = 'queued'
    order by queue_pos, id limit 1;
  select * into following from tickets where shop_id = p_shop and status = 'queued'
    order by queue_pos, id offset 1 limit 1;
  if following.group_id is null or following.customer_id is null or following.group_id = first_group then return; end if;
  insert into booking_near_alerts(group_id) values(following.group_id) on conflict do nothing;
  if found then
    perform notify_user(following.customer_id, p_shop, 'bell', 'دورك قرّب', 'فيه واحد قبلك في الدور. خليك قريب من المحل.');
  end if;
end $$;

create function shop_call_simple(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  select * into t from tickets where id = p_ticket;
  if not found then raise exception 'الحجز مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  perform lock_shop(t.shop_id);
  if shop_mode(t.shop_id) <> 'simple' then raise exception 'نادِ الزبون من شاشة الدور.' using errcode = 'P0001'; end if;
  update tickets set status = 'called', called_at = now()
    where id = p_ticket and status = 'queued' and group_id is not null and customer_id is not null;
  if found then perform refresh_shop_counts(t.shop_id); end if;
end $$;

revoke all on table booking_near_alerts from public;
revoke all on function ticket_turn_alert(), notify_booking_near(uuid), shop_call_simple(uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table booking_near_alerts from anon, authenticated;
    revoke all on function ticket_turn_alert(), notify_booking_near(uuid) from anon, authenticated;
    revoke all on function shop_call_simple(uuid) from anon;
    grant execute on function shop_call_simple(uuid) to authenticated;
  end if;
end $$;


create or replace function notify_topic(p_kind text, p_shop uuid, p_title text) returns text
language sql immutable as $$
  select case
    when p_kind = 'warn' then null
    when p_title in ('المحل قبل حجزك', 'المحل أكد ميعادك', 'اتحجز دورك', 'اتحجزت أدوار المجموعة', 'طلبك اتبعت للمحل', 'اتحجز') then 'booking'
    when p_title in ('اتحرك دلوقتي', 'ميعادك قرّب') then 'move'
    when p_title in ('دورك جه!', 'دورك قرّب', 'بدأت الحلاقة', 'نعيمًا!') then 'turn'
    when p_title in ('رسالة من الزبون', 'رسالة من الحلاق') then 'chat'
    when p_title in ('عرض سعر جديد', 'الزبون اختار عرضك', 'طلب حلاقة في البيت') then 'home'
    when p_title in ('طلب حجز جديد', 'طلب ميعاد جديد', 'حجز جديد اتقبل تلقائي', 'ميعاد جديد اتأكد تلقائي') then 'request'
    when p_title like '% بيقول دفع %' or p_title in ('اتدفع الاشتراك', 'كسبت شهر ببلاش') then 'payment'
    when p_title like 'دفعة اشتراك%' then 'admin_payment'
    when p_title in ('شغّل محل جديد', 'محل جديد مستني التفعيل') then 'admin_shop'
    when p_title in ('استخدمت 80% من باقتك') then null
    when p_title = 'جه وقت الحلاقة؟' then 'offers'
    -- anything else a shop sends as plain info is a shop offer (shop_offer_send)
    when p_kind = 'info' and p_shop is not null then 'offers'
    else null
  end;
$$;

create or replace function pull_next(p_chair uuid, p_now timestamptz) returns boolean
language plpgsql security definer set search_path = public as $$
declare c chairs; s shops; t tickets; grace numeric; since numeric;
begin
  select * into c from chairs where id = p_chair;
  if c.status <> 'free' then return false; end if;
  select * into s from shops where id = c.shop_id;
  select tk.* into t from tickets tk
    left join chairs pc on pc.id = tk.preferred_chair_id
    where tk.shop_id = c.shop_id and tk.status = 'queued'
      and (tk.preferred_chair_id is null or tk.preferred_chair_id = c.id or pc.status = 'off')
    order by tk.queue_pos limit 1;
  if t.id is null then return false; end if;
  if t.checked_in then
    perform start_service(c.id, t.id, p_now);
  else
    since := coalesce(extract(epoch from (p_now - t.notified_leave_at)) / 60, 0);
    grace := greatest(s.grace_minutes, t.travel_min + 5 - since);
    update chairs set status = 'waiting', ticket_id = t.id, grace_until = p_now + make_interval(secs => grace * 60), ends_at = null where id = c.id;
    update tickets set status = 'called', called_at = p_now, chair_id = c.id where id = t.id;
  end if;
  return true;
end $$;

create or replace function start_service(p_chair uuid, p_ticket uuid, p_now timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; c chairs;
begin
  select * into t from tickets where id = p_ticket;
  update chairs set status = 'busy', ticket_id = t.id, ends_at = p_now + make_interval(mins => t.duration_min), grace_until = null
    where id = p_chair returning * into c;
  update tickets set status = 'serving', started_at = p_now, chair_id = p_chair, checked_in = true where id = t.id;
  if t.status <> 'queued' then
    perform notify_user(t.customer_id, t.shop_id, 'info', 'بدأت الحلاقة', 'مع ' || c.barber_name);
  end if;
end $$;

create or replace function refresh_shop_counts(p_shop uuid) returns void language sql security definer set search_path = public as $$
  update shops s set
    queue_len = (select count(*) from tickets t where t.shop_id = s.id and t.status = 'queued'),
    free_chairs = (select count(*) from chairs c where c.shop_id = s.id and c.status = 'free')
  where s.id = p_shop;
  select notify_booking_near(p_shop);
$$;
