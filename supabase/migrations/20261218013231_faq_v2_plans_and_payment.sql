-- SUBSCRIPTION_V2_PLAN 11: help after the move of every shop to V2 (#594).
-- 1) An answer written for a plan also covers the V2 plan made from it (plus from pro, startup from start), like
--    run_cutover does; #594 moved the shops but not the help, so the 12 shops moved from pro to plus lost 3 answers.
-- One answer can gain two plans (start and pro): add them together, an UPDATE ... FROM would take only one match.
update public.faq f set plans = f.plans || array(
  select distinct v.plan_key from subscription_v2.plan_versions v
  where v.plan_key <> v.source_key and v.source_key = any (f.plans) and not v.plan_key = any (f.plans) order by 1)
where exists (select 1 from subscription_v2.plan_versions v
  where v.plan_key <> v.source_key and v.source_key = any (f.plans) and not v.plan_key = any (f.plans));

-- 2) Two seeded answers are out of date; changed only while they still read as seeded (an admin edit is kept).
-- Payment: the receipt image replaced the transfer reference (20261215174112_payment_proof_required).
update public.faq set
  a_ar = 'من صفحة الاشتراك اختار الباقة والمدة، وحوّل المبلغ على فودافون كاش أو إنستاباي على أرقام احلقلي اللي ظاهرة. بعدين اكتب رقم اللي حوّل وارفع صورة التحويل، والإدارة بتأكد وتفعّل الباقة.',
  a_en = 'On the plan page choose the plan and period, then transfer the amount by Vodafone Cash or InstaPay to the Ehlaqly numbers shown. Then enter the sender number and upload a photo of the transfer; the admin confirms and the plan starts.'
where q_ar = 'إزاي أدفع الاشتراك؟'
  and a_ar = 'من صفحة الاشتراك اختار الباقة والمدة، وحوّل المبلغ على فودافون كاش أو إنستاباي على أرقام احلقلي اللي ظاهرة. بعدين اكتب رقم اللي حوّل ورقم العملية، والإدارة بتأكد وتفعّل الباقة.';
-- Used-up bookings: a paid plan can now buy extra bookings (quota_addon_order).
update public.faq set
  a_ar = 'كل باقة ليها عدد زباين في الشهر بيتحسب لما تقبل الحجز. لو خلصوا، اشتري حجوزات إضافية أو رقّي الباقة من صفحة الاشتراك، أو استنى بداية الشهر الجديد لباقتك.',
  a_en = 'Each plan has a monthly number of customers, counted when you accept a booking. When they run out, buy extra bookings or upgrade from the plan page, or wait for your plan''s new month.'
where q_ar = 'خلصت عدد الزباين اللي في باقتي، أعمل إيه؟'
  and a_ar = 'كل باقة ليها عدد زباين في الشهر بيتحسب لما تقبل الحجز. لو خلصوا، رقّي الباقة من صفحة الاشتراك أو استنى الشهر الجديد.';
