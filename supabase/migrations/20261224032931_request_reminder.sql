-- About 12% of requests ended with no answer from the shop (docs/LAUNCH_SUGGESTIONS.md, 6).
-- 1. requests_tick reminds the owner once, 5 minutes into the 10-minute reply limit (tickets.reminded_at, unused
--    since the old reminder job was dropped). The limit itself does not change.
-- 2. The customer's «المحل ما ردش» notice opens the request page, which leads to other shops nearby.
-- 3. The new notice follows the owner's «طلب حجز جديد» switch.

-- live version from 20261212000357_notify_reminder_changes.sql
create or replace function notify_topic(p_kind text, p_shop uuid, p_title text) returns text
language sql immutable as $$
  select case
    when p_kind = 'warn' then null
    when p_title in ('المحل قبل حجزك', 'المحل أكد ميعادك', 'اتحجز دورك', 'اتحجزت أدوار المجموعة', 'طلبك اتبعت للمحل', 'اتحجز') then 'booking'
    when p_title in ('اتحرك دلوقتي', 'ميعادك قرّب') then 'move'
    when p_title in ('دورك جه!', 'دورك قرّب', 'بدأت الحلاقة', 'نعيمًا!') then 'turn'
    when p_title in ('رسالة من الزبون', 'رسالة من الحلاق') then 'chat'
    when p_title in ('عرض سعر جديد', 'الزبون اختار عرضك', 'طلب حلاقة في البيت') then 'home'
    when p_title in ('طلب حجز جديد', 'طلب ميعاد جديد', 'حجز جديد اتقبل تلقائي', 'ميعاد جديد اتأكد تلقائي',
                     'طلب حجز مستني ردك') then 'request'
    when p_title like '% بيقول دفع %' or p_title in ('اتدفع الاشتراك', 'كسبت شهر ببلاش') then 'payment'
    when p_title like 'دفعة اشتراك%' then 'admin_payment'
    when p_title in ('شغّل محل جديد', 'محل جديد مستني التفعيل') then 'admin_shop'
    when p_title in ('استخدمت 80% من باقتك') then null
    when p_title = 'جه وقت الحلاقة؟' then 'reminder'
    when p_title in ('المحل اقترح ميعاد تاني', 'زبون هيتأخر', 'الزبون وافق على الميعاد', 'الزبون مش مناسبه الميعاد',
                     'المحل اتقفل للطلبات') then 'changes'
    -- anything else a shop sends as plain info is a shop offer (shop_offer_send)
    when p_kind = 'info' and p_shop is not null then 'offers'
    else null
  end;
$$;

-- live version from 20261212010408_reminders_and_races.sql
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
      -- opens the request itself, which has «شوف حلاقين تانيين قريبين»
      insert into notifications (user_id, shop_id, kind, title, body, url)
      select r.cust, r.sid, 'warn', 'المحل ما ردش على طلبك', 'جرّب تحجز في محل تاني قريب، أو اتصل بالمحل.', '/r/' || r.group_id
      where r.cust is not null;
      n := n + 1;
    end if;
  end loop;

  -- halfway through the 10 minutes: one reminder to the owner. What expired above is no longer 'requested'.
  for r in
    update tickets set reminded_at = now()
    where status = 'requested' and proposed_at is null and reminded_at is null and requested_at < now() - interval '5 minutes'
    returning group_id, shop_id, group_index
  loop
    if r.group_index = (select min(group_index) from tickets where group_id = r.group_id) then
      perform notify_user((select owner_id from shops where id = r.shop_id), r.shop_id, 'bell', 'طلب حجز مستني ردك',
        'فيه زبون مستني من 5 دقايق. اقبل أو ارفض من «الطلبات» قبل ما الطلب يتلغي لوحده.');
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
