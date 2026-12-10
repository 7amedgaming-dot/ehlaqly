-- Decision 91: two more switches in «الإعدادات ← الإشعارات».
--   reminder: «جه وقت الحلاقة؟» (it shared «العروض» before).
--   changes:  a booking that changes without being cancelled (a new time proposed and the answer to it, a late
--             customer, a shop that stopped taking requests). Before, these could not be switched off.
-- Cancellations, no-shows and payment problems ('warn') still always go out.

-- live version: 20261212000118_booking_ticket_turns.sql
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
    when p_title = 'جه وقت الحلاقة؟' then 'reminder'
    when p_title in ('المحل اقترح ميعاد تاني', 'زبون هيتأخر', 'الزبون وافق على الميعاد', 'الزبون مش مناسبه الميعاد',
                     'المحل اتقفل للطلبات') then 'changes'
    -- anything else a shop sends as plain info is a shop offer (shop_offer_send)
    when p_kind = 'info' and p_shop is not null then 'offers'
    else null
  end;
$$;
