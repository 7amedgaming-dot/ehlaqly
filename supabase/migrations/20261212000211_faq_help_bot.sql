-- faq help bot (master plan R24.1, R24.2, R24.3, and the chatbot part of R8.9)
--
--  * A help bot with no AI: ready-made questions and answers, by section, for customers or barbers,
--    and for barbers optionally only on some plans.
--  * Anyone reads the active ones through faq_list(audience, plan). Only the admin adds, edits and
--    deletes them (Arabic required, English optional), through admin_faq_*.
--  * احلقلي's support WhatsApp and e-mail move from the code to app_settings ('support'), set by the admin.
--    support_contacts() reads them for every screen.

create table if not exists faq (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('bookings', 'account', 'reviews', 'problems', 'subscriptions', 'system', 'support')),
  audience text not null default 'all' check (audience in ('all', 'customer', 'barber')),
  plans text[],                       -- null = every plan; else only barbers whose shop is on one of these plans
  q_ar text not null check (length(trim(q_ar)) between 3 and 200),
  a_ar text not null check (length(trim(a_ar)) between 3 and 2000),
  q_en text check (q_en is null or length(q_en) <= 200),
  a_en text check (a_en is null or length(a_en) <= 2000),
  sort int not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles (id) on delete set null
);
create index if not exists faq_section_sort on faq (section, sort);
alter table faq enable row level security;
-- No policies: browser roles read through faq_list and write only through the admin RPCs.
do $$ begin
  revoke all on table faq from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table faq from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table faq from authenticated'; end if;
end $$;

/** One FAQ row as the screens see it. */
create or replace function faq_json(f faq) returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object('id', f.id, 'section', f.section, 'audience', f.audience, 'plans', to_jsonb(f.plans),
    'q_ar', f.q_ar, 'a_ar', f.a_ar, 'q_en', f.q_en, 'a_en', f.a_en, 'sort', f.sort, 'active', f.active)
$$;

/**
 * The help bot's questions for a customer or a barber (anyone, signed in or not).
 * p_plan: the barber's shop plan; a question limited to some plans shows only on those.
 * A barber with no shop yet (p_plan null) sees only the questions for every plan.
 */
create or replace function faq_list(p_audience text, p_plan text default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(faq_json(f) order by f.section, f.sort, f.created_at), '[]'::jsonb)
  from faq f
  where f.active
    and f.audience in ('all', case when p_audience = 'barber' then 'barber' else 'customer' end)
    and (f.plans is null or (p_audience = 'barber' and p_plan is not null and p_plan = any (f.plans)))
$$;

/** Every question, hidden ones too (admin). */
create or replace function admin_faq_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return (select coalesce(jsonb_agg(faq_json(f) order by f.section, f.sort, f.created_at), '[]'::jsonb) from faq f);
end $$;

/** Adds (p_id null) or edits a question. Returns the saved row. */
create or replace function admin_faq_save(p_id uuid, p_section text, p_audience text, p_plans text[],
  p_q_ar text, p_a_ar text, p_q_en text default null, p_a_en text default null, p_sort int default 100, p_active boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ps text[] := case when p_plans is null or cardinality(p_plans) = 0 then null
                    else (select array_agg(distinct x order by x) from unnest(p_plans) x) end;
  r faq;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_section is null or p_section not in ('bookings', 'account', 'reviews', 'problems', 'subscriptions', 'system', 'support') then
    raise exception 'اختار القسم.' using errcode = 'P0001';
  end if;
  if coalesce(p_audience, '') not in ('all', 'customer', 'barber') then raise exception 'اختار مين يشوف السؤال.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_q_ar, ''))) < 3 or length(trim(coalesce(p_a_ar, ''))) < 3 then
    raise exception 'اكتب السؤال والإجابة بالعربي.' using errcode = 'P0001';
  end if;
  if length(trim(p_q_ar)) > 200 or length(trim(p_a_ar)) > 2000 or length(coalesce(p_q_en, '')) > 200 or length(coalesce(p_a_en, '')) > 2000 then
    raise exception 'السؤال لحد ٢٠٠ حرف والإجابة لحد ٢٠٠٠ حرف.' using errcode = 'P0001';
  end if;
  if ps is not null and exists (select 1 from unnest(ps) x where not exists (select 1 from plans where key = x)) then
    raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001';
  end if;
  if ps is not null and p_audience = 'customer' then
    raise exception 'الباقات للحلاقين بس. خلّي السؤال للحلاقين أو للكل.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into faq (section, audience, plans, q_ar, a_ar, q_en, a_en, sort, active, updated_by)
    values (p_section, p_audience, ps, trim(p_q_ar), trim(p_a_ar), nullif(trim(coalesce(p_q_en, '')), ''), nullif(trim(coalesce(p_a_en, '')), ''),
            coalesce(p_sort, 100), coalesce(p_active, true), auth.uid())
    returning * into r;
  else
    update faq set section = p_section, audience = p_audience, plans = ps, q_ar = trim(p_q_ar), a_ar = trim(p_a_ar),
      q_en = nullif(trim(coalesce(p_q_en, '')), ''), a_en = nullif(trim(coalesce(p_a_en, '')), ''),
      sort = coalesce(p_sort, sort), active = coalesce(p_active, active), updated_at = now(), updated_by = auth.uid()
    where id = p_id returning * into r;
    if r.id is null then raise exception 'السؤال ده مش موجود.' using errcode = 'P0001'; end if;
  end if;
  return faq_json(r);
end $$;

create or replace function admin_faq_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  delete from faq where id = p_id;
  if not found then raise exception 'السؤال ده مش موجود.' using errcode = 'P0001'; end if;
end $$;

-- ============================================================ support contacts

insert into app_settings (key, value) values ('support', '{"whatsapp": "201141036287", "email": "ehlaqly.eg@gmail.com"}'::jsonb)
on conflict (key) do nothing;

/** احلقلي's support WhatsApp (international digits) and e-mail (public on purpose). */
create or replace function support_contacts() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = 'support'), '{}'::jsonb)
$$;

/** The admin sets the support WhatsApp and e-mail. Empty hides that way. */
create or replace function admin_set_support(p_whatsapp text, p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  w text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), '');
  e text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v jsonb;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if w ~ '^01[0125][0-9]{8}$' then w := '2' || w; end if;          -- Egyptian local 01… → 201…
  if w is not null and w !~ '^[1-9][0-9]{9,14}$' then
    raise exception 'رقم الواتساب لازم يكون بكود الدولة، زي 201012345678.' using errcode = 'P0001';
  end if;
  if e is not null and (e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 120) then
    raise exception 'الإيميل مش مظبوط.' using errcode = 'P0001';
  end if;
  v := jsonb_strip_nulls(jsonb_build_object('whatsapp', w, 'email', e));
  insert into app_settings (key, value, updated_by) values ('support', v, auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  return v;
end $$;

-- ============================================================ starter questions

insert into faq (section, audience, plans, sort, q_ar, a_ar, q_en, a_en) values
-- bookings (customers)
('bookings', 'customer', null, 10, 'إزاي أحجز عند حلاق؟',
 'افتح الرئيسية، اختار الحلاق القريب منك، وبعدين «احجز دلوقتي» عشان تدخل الدور، أو «احجز ميعاد» عشان تختار يوم وساعة. هيوصلك رقم دورك لما الحلاق يقبل.',
 'How do I book a barber?',
 'Open the home screen, pick a nearby barber, then tap "Book now" to join the queue or "Book a time" to choose a day and hour. You get your ticket number once the barber accepts.'),
('bookings', 'customer', null, 20, 'إيه الفرق بين «طلب» و«حجز مؤكد»؟',
 'الحجز بيفضل طلب لحد ما الحلاق يقبله. أول ما يقبل بيبقى مؤكد وبياخد رقم دور. لو الحلاق رفض أو الطلب خلص وقته، بيوصلك إشعار وتقدر تحجز عند حد تاني.',
 'What is the difference between a request and a confirmed booking?',
 'A booking stays a request until the barber accepts it. Once accepted it is confirmed and gets a ticket number. If the barber declines or the request runs out of time, you get a notification and can book elsewhere.'),
('bookings', 'customer', null, 30, 'المواعيد بتكون إزاي؟',
 'المواعيد كل نص ساعة، وعلى قد عدد الكراسي في المحل. ادخل الدور قبل ميعادك بربع ساعة عشان ما يفوتكش.',
 'How do appointments work?',
 'Appointments are in half-hour slots, limited by the number of chairs in the shop. Join the queue 15 minutes before your time so you don''t miss it.'),
('bookings', 'customer', null, 40, 'أقدر أحجز لأكتر من شخص؟',
 'أيوه، تقدر تحجز لمجموعة في نفس الحجز. الحلاق بيقبل المجموعة كلها أو يرفضها كلها.',
 'Can I book for more than one person?',
 'Yes, you can book a group in one booking. The barber accepts or declines the whole group together.'),
('bookings', 'customer', null, 50, 'إزاي ألغي حجزي؟',
 'من «حجوزاتي» افتح الحجز واضغط «إلغاء». الغِ بدري على قد ما تقدر عشان الحلاق يدّي الدور لحد تاني.',
 'How do I cancel my booking?',
 'Open the booking from "My bookings" and tap "Cancel". Cancel as early as you can so the barber can give the turn to someone else.'),
-- account (everyone)
('account', 'all', null, 10, 'إزاي أعمل حساب؟',
 'الحساب الجديد بيتعمل برقم موبايلك. هيوصلك كود من ٦ أرقام على واتساب تكتبه عشان نتأكد إن الرقم بتاعك.',
 'How do I create an account?',
 'New accounts are made with your mobile number. You get a 6-digit code on WhatsApp to confirm the number is yours.'),
('account', 'all', null, 20, 'نسيت كلمة السر، أعمل إيه؟',
 'في صفحة الدخول اضغط «نسيت كلمة السر» واكتب رقمك. هيوصلك كود تعمل بيه كلمة سر جديدة.',
 'I forgot my password. What do I do?',
 'On the sign-in page tap "Forgot password" and enter your number. You get a code to set a new password.'),
('account', 'all', null, 30, 'أقدر أدخل بجوجل؟',
 'أيوه، لو ربطت جوجل بحسابك من «حسابي». جوجل بيدخّلك على حساب موجود، لكن الحساب الجديد بيتعمل بالموبايل الأول.',
 'Can I sign in with Google?',
 'Yes, once you link Google to your account from "My account". Google signs you in to an existing account; new accounts start with a phone number.'),
('account', 'all', null, 40, 'إزاي أمسح حسابي؟',
 'من «حسابي» اضغط «مسح الحساب» تحت. بياناتك الشخصية بتتمسح، والرقم يقدر يعمل حساب جديد بعد كده.',
 'How do I delete my account?',
 'From "My account" tap "Delete account" at the bottom. Your personal data is removed and the number can sign up again later.'),
('account', 'all', null, 50, 'إزاي أغيّر اللغة أو الشكل الغامق؟',
 'من «الإعدادات» تقدر تختار العربي أو الإنجليزي، والشكل الفاتح أو الغامق.',
 'How do I change the language or dark mode?',
 'In "Settings" you can choose Arabic or English, and the light or dark look.'),
-- reviews
('reviews', 'customer', null, 10, 'إزاي أقيّم الحلاق؟',
 'بعد ما الحلاقة تخلص، هيظهرلك طلب تقييم في «حجوزاتي». اختار النجوم واكتب رأيك لو حابب.',
 'How do I rate the barber?',
 'After your haircut is done, a rating request appears in "My bookings". Pick the stars and add a comment if you like.'),
('reviews', 'customer', null, 20, 'مين بيشوف تقييمي؟',
 'التقييم بيظهر في صفحة المحل للناس من غير رقم موبايلك. التقييمات المسيئة بتتشال.',
 'Who sees my review?',
 'Your review shows on the shop page without your phone number. Abusive reviews are removed.'),
('reviews', 'barber', null, 30, 'زبون كتب تقييم مش حقيقي، أعمل إيه؟',
 'كلّم الدعم وابعت اسم المحل وتاريخ التقييم، وهنراجعه.',
 'A customer left an unfair review. What can I do?',
 'Contact support with your shop name and the review date, and we will look into it.'),
-- problems (everyone)
('problems', 'all', null, 10, 'كود واتساب ما وصلش.',
 'اتأكد إن الرقم مكتوب صح وإن واتساب شغال على نفس الرقم، واستنى دقيقة وجرّب تاني. لو لسه ما وصلش، كلّم الدعم.',
 'The WhatsApp code did not arrive.',
 'Check the number is right and WhatsApp is active on it, wait a minute and try again. If it still does not arrive, contact support.'),
('problems', 'all', null, 20, 'الإشعارات مش بتوصلني.',
 'شغّل الإشعارات من التطبيق واسمح بيها في إعدادات الموبايل. على الآيفون لازم تضيف احلقلي للشاشة الرئيسية الأول.',
 'I am not getting notifications.',
 'Turn notifications on in the app and allow them in your phone settings. On iPhone, add Ehlaqly to the home screen first.'),
('problems', 'customer', null, 30, 'مش لاقي حلاقين قريبين مني.',
 'اتأكد إنك سامح للتطبيق يعرف مكانك، أو غيّر مكانك يدوي من الرئيسية. لو مفيش محلات في منطقتك لسه، قريب هتنضم محلات أكتر.',
 'I can''t find barbers near me.',
 'Make sure the app can use your location, or set your location by hand on the home screen. If there are no shops in your area yet, more are joining soon.'),
('problems', 'all', null, 40, 'التطبيق بيقف أو مش بيحمّل.',
 'اقفل التطبيق وافتحه تاني، واتأكد من النت. لو المشكلة فضلت، كلّمنا وقولنا نوع موبايلك وإيه اللي حصل.',
 'The app freezes or won''t load.',
 'Close and reopen the app and check your connection. If it continues, contact us with your phone model and what happened.'),
-- subscriptions (barbers)
('subscriptions', 'barber', null, 10, 'الزبون بيدفع لاحلقلي حاجة؟',
 'لأ. الزبون عمره ما بيدفع لاحلقلي. المحل بس هو اللي بيدفع اشتراك شهري.',
 'Do customers pay Ehlaqly anything?',
 'No. Customers never pay Ehlaqly. Only the shop pays a monthly plan.'),
('subscriptions', 'barber', null, 20, 'إزاي أدفع الاشتراك؟',
 'من صفحة الاشتراك اختار الباقة والمدة، وحوّل المبلغ على فودافون كاش أو إنستاباي على أرقام احلقلي اللي ظاهرة. بعدين اكتب رقم اللي حوّل ورقم العملية، والإدارة بتأكد وتفعّل الباقة.',
 'How do I pay for my plan?',
 'On the plan page choose the plan and period, then transfer the amount by Vodafone Cash or InstaPay to the Ehlaqly numbers shown. Then enter the sender number and the transfer reference; the admin confirms and the plan starts.'),
('subscriptions', 'barber', null, 30, 'فيه شهر مجاني؟',
 'أيوه، أول شهر مجاني من يوم ما الإدارة تفعّل المحل، وأول شهر مدفوع عليه خصم. الأسعار الحالية ظاهرة في شاشة الاشتراك.',
 'Is there a free month?',
 'Yes, the first month is free from the day the admin activates your shop, and your first paid month is discounted. Current prices are on the plan screen.'),
('subscriptions', 'barber', null, 40, 'الاشتراك السنوي بكام؟',
 'السنة بتمن ١٠ شهور بس، يعني شهرين ببلاش.',
 'How much is a yearly plan?',
 'A year costs only 10 months, so two months are free.'),
('subscriptions', 'barber', array['start', 'pro'], 50, 'خلصت عدد الزباين اللي في باقتي، أعمل إيه؟',
 'كل باقة ليها عدد زباين في الشهر بيتحسب لما تقبل الحجز. لو خلصوا، رقّي الباقة من صفحة الاشتراك أو استنى الشهر الجديد.',
 'I used up my monthly customers. What now?',
 'Each plan has a monthly number of customers, counted when you accept a booking. When they run out, upgrade from the plan page or wait for the new month.'),
-- the system (barbers)
('system', 'barber', null, 10, 'إزاي أقبل أو أرفض طلب حجز؟',
 'الطلبات الجديدة بتظهر في الديسك. اضغط «قبول» عشان الزبون ياخد رقم دور، أو «رفض» لو مش هتقدر.',
 'How do I accept or decline a booking request?',
 'New requests appear on your desk. Tap "Accept" to give the customer a ticket number, or "Decline" if you can''t take it.'),
('system', 'barber', null, 20, 'إيه هي الفواتير؟',
 'الفواتير دفتر المحل: تسجّل فيها أي زبون، من الشارع أو دايم أو من التطبيق أو بالتليفون. ما بتتحسبش على باقتك.',
 'What are receipts?',
 'Receipts are your shop''s own book-keeping: log any customer, walk-in, regular, app or phone. They never count against your plan.'),
('system', 'barber', array['start'], 30, 'الباقة الأساسية بتشتغل إزاي؟',
 'الباقة الأساسية ديسك بسيط: الطلبات بتجيلك تقبلها بإيدك، وتقدر تسجّل زباين التليفون.',
 'How does the Basic plan work?',
 'The Basic plan is a simple desk: requests come to you and you accept them by hand, and you can log phone customers.'),
('system', 'barber', array['pro', 'chain'], 40, 'إزاي أضيف حلاق أو كرسي؟',
 'من صفحة الفريق ابعت كود الدعوة للحلاق عشان ينضم، وزوّد الكراسي من الإعدادات. عدد الكراسي والحلاقين على قد باقتك.',
 'How do I add a barber or a chair?',
 'From the team page send the invite code so the barber can join, and add chairs in settings. The number of chairs and barbers depends on your plan.'),
('system', 'barber', array['pro', 'chain'], 50, 'إيه هو القبول التلقائي؟',
 'لو شغّلته، الطلبات بتتقبل لوحدها وبياخد الزبون رقم دوره على طول من غير ما تضغط قبول.',
 'What is auto-accept?',
 'When on, requests are accepted automatically and the customer gets a ticket number right away, without you tapping Accept.'),
('system', 'barber', array['system'], 60, 'ليه محلي مش ظاهر للزباين؟',
 'باقة «سيستم» ديسك داخلي للمحل بس: المحل مش بيظهر للزباين في التطبيق ومفيش حجوزات منه. عشان تظهر وتستقبل حجوزات، رقّي لباقة تانية.',
 'Why is my shop not shown to customers?',
 'The "System" plan is an internal desk only: the shop is not listed for customers and takes no app bookings. To be listed and take bookings, upgrade to another plan.'),
('system', 'barber', null, 70, 'لازم أربط إيميل؟',
 'أيوه، الحلاق أو صاحب المحل لازم يربط إيميل بحسابه قبل ما يفتح محل أو ينضم لمحل، عشان يقدر يرجّع حسابه لو حصل حاجة.',
 'Do I need to link an e-mail?',
 'Yes, barbers and shop owners must link an e-mail before opening or joining a shop, so they can recover the account.'),
-- support (everyone)
('support', 'all', null, 10, 'إزاي أكلّم الدعم؟',
 'كلّمنا على واتساب أو ابعتلنا إيميل من الزراير اللي تحت، وهنرد عليك في أقرب وقت.',
 'How do I contact support?',
 'Message us on WhatsApp or send an e-mail with the buttons below, and we will reply as soon as we can.')
;

-- ============================================================ grants
do $$
declare f text;
begin
  revoke all on function faq_json(faq) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function faq_json(faq) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on function faq_json(faq) from authenticated'; end if;
  -- public read
  foreach f in array array['faq_list(text, text)', 'support_contacts()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('grant execute on function %s to anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
  -- admin only (checked inside)
  foreach f in array array['admin_faq_list()', 'admin_faq_save(uuid, text, text, text[], text, text, text, text, int, boolean)',
                           'admin_faq_delete(uuid)', 'admin_set_support(text, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
