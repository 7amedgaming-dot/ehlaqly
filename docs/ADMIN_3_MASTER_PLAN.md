# Admin Dashboard 3.0: سجل المتطلبات والخطة

اتسجل يوم 2026-12-12 (توقيت القاهرة) على فرع `docs/admin-3-register` من `origin/main` عند `c529bb6`. **الملف ده تسجيل بس: ما اتنفذش منه أي بند في الجلسة دي.**

- المصدر: قائمة الاستمرارية المختصرة في «Universal AI Continuation & Handoff Protocol» اللي بعتها المالك يوم 2026-12-12 (القسم 4)، وموافقة المالك «نفذ» على تسجيلها في نفس اليوم.
- البرومبت الكامل الأقدم بتاع Admin 3.0 **مش موجود في المستودع ولا اتبعت للجلسة دي**. لما يتوفر، انقل تفاصيله هنا بنصها ومتبدّلش حاجة من غير ما تحفظ القديم. لحد ده، أي تفصيلة مش مكتوبة هنا تتسأل للمالك ومتتخمنش.
- المرجع اللي قبله: [Admin 2.0](archive/ADMIN_2_IMPLEMENTATION_PLAN.md). كتير من البنود ليها أساس هناك؛ ابدأ كل بند بحصر الموجود عشان مفيش حاجة تتعمل مرتين.

## الحالات

ينتظر التنفيذ · جزئي · منفذ غير مختبر · منفذ ومختبر · غير متحقق منه.
الدمج والترحيل والنشر والتحقق بيتسجلوا كل واحد لوحده:
**Approved ≠ Implemented ≠ Tested ≠ Merged ≠ Migrated ≠ Deployed ≠ Verified**

## بوابة البدء (لازم تتقفل قبل أول PR كود في Admin 3.0)

1. **خطة الريفاكتور** ([refactor.md](archive/refactor.md)، [REFACTOR_HANDOFF.md](archive/REFACTOR_HANDOFF.md)): وقت التسجيل، الأجزاء 1–5 مدموجة ومنشورة. الجزء 6 مدموج، وإصلاح الـtrigger (#342) مدموج، بس SQL الإنتاج بتاعه لسه متحققش. الجزء 7 PR مفتوح (#341)، والأجزاء 8–10 متبقية. `AGENTS.md` §3 بيمنع وجود PRين لمرحلتين مفتوحين في نفس الوقت، فـAdmin 3.0 يبدأ بعد الريفاكتور أو بقرار صريح من المالك بالترتيب.
2. **فروع شغالة:** `feat/offline-nearby-reopen` و`feat/ehlaqly-unified-account` كان عليهم شغل يوم 2026-12-12. افحصهم قبل ما تلمس نفس الملفات.
3. **الإصلاحات الحرجة (A3.1)** لازم تتراجع الأول.

## السجل

| ID | المتطلب | الحالة | الأساس الموجود (للحصر، مش دليل تنفيذ) | معيار القبول |
| --- | --- | --- | --- | --- |
| A3.1 | التحقق من الإصلاحات الحرجة: الأمان وRLS والترحيلات والإشعارات وإعادة المحاولة والبيع Offline والحجوزات المتزامنة والموقع واستعادة الجلسة. ما يتعادش اللي ثبت قفله. | منفذ ومتحقق منه (2026-12-14، الجدول تحت) | refactor PR 1–6 (#333–#339، #342)؛ R27.4، R27.7؛ قرار 24 (offline)؛ قرار 73 (الجلسة)؛ Location 2.0 | جدول بكل بند وPR والترحيل وحالة التطبيق في التجريبي والإنتاج، بأدلة من الكتالوج وCI وRailway. أي فجوة تبقى بند في PR منفصل. |
| A3.2 | كل صفحات الأدمن تشتغل من 320px للموبايل، والتابلت، والكمبيوتر لحد 1920px وأكتر، مع RTL/LTR والفاتح والداكن حسب الهوية (Montserrat Arabic Bold، الأزرار الأساسية زرقا، الفاتح هو الافتراضي). | منفذ على مستوى الأقسام (2026-12-14) | `e2e/admin-responsive.spec.ts` + `e2e/admin-fixtures.ts`: الـ13 قسم × 6 مقاسات × RTL/LTR × فاتح/داكن، من غير شاشة خطأ ولا scroll أفقي. اتصلح: class `wrap` ماكانش ليه CSS (صفوف الفلاتر ما كانتش بتلف) وعمود grid الأدمن على الموبايل. مش متغطي: نوافذ التفاصيل والحوارات المفتوحة. | e2e responsive على 320 / 375 / 768 / 1024 / 1440 / 1920 لكل قسم أدمن، بالاتجاهين والوضعين، من غير scroll أفقي. |
| A3.3 | Shop ID رقمي عام يبدأ من 1000، فريد وثابت، للمحلات القديمة والجديدة والفروع، من غير تغيير الـUUID ومن غير إعادة استخدام كود محل اتمسح. | منفذ ومختبر ومدموج (#426) ومطبق في التجريبي والإنتاج (2026-12-14) | `shops.shop_code`، `20261214041803_shop_public_code.sql` | migration آمنة (sequence من 1000، backfill للقديم بترتيب ثابت، unique، immutable trigger)، اختبار تزامن لإنشاء محلات متوازية، واختبار إن الكود ما يرجعش بعد المسح. |
| A3.4 | الكود يظهر للعميل والحلاق والأدمن، وفي كروت المحلات والحجوزات والفواتير والتقارير والمشاركة والدعم، والبحث بيه بالأرقام العربية والإنجليزية، من غير ما يتخطى قيود ظهور المحلات أو الصلاحيات. | منفذ ومختبر ومنشور (2026-12-14، الجزءين) | `20261214043512_shop_code_show_and_search.sql`؛ بحث الأدمن Ctrl+K (Admin 2.0 §5) | محل مخفي أو System Only ما يطلعش للعميل بالبحث بالكود؛ اختبار `٠١٢٣` = `0123`. |
| A3.5 | الأدمن يضيف محل ببياناته وموقعه وباقته واشتراكه وأسعاره حسب الصلاحيات، والمالك يتربط بعد إثبات ملكية رقم الموبايل. | ✅ في الكود (2026-12-15؛ مستني الـmigration والـDeploy) | `register_owner`، `shop_set_place`، `admin_shop_set_plan`، `admin_shop_set_limits` | RPC بصلاحية محددة + audit؛ الربط بكود تحقق على رقم المالك؛ مفيش سعر مكتوب في الكود (`plans`). |
| A3.6 | حالة دفع قابلة للإدارة: مدفوع / غير مدفوع / جزئي / مجاني / في انتظار التأكيد، منفصلة عن الاشتراك وحالة المحل والظهور. الدفعات الخارجية (كاش، تحويل، فودافون كاش، إنستاباي وغيرها) تتسجل في السجل المالي مع فاتورة وAudit Log ومنع التكرار. | جزئي | مركز المدفوعات (Admin 2.0 §13)، المراجعة اليدوية ([MANUAL_PAYMENT_SYSTEM.md](MANUAL_PAYMENT_SYSTEM.md))، `platform_audit_log` | القواعد اتقررت 2026-12-15 (تحت). فاضل: تسجيل دفعة خارجية من الأدمن. اختبار idempotency لنفس الدفعة. |
| A3.7 | التجديد والتمديد وتغيير الباقة والأسعار الخاصة والخصومات والتصحيح والاسترداد، داخل قواعد الباقات والسجل المالي. | جزئي | Admin 2.0 §11 (التمديد اليدوي والخصم الخاص للمحل ✅)؛ `admin_shop_set_plan`، `admin_shop_free_days`، `admin_shop_set_deal`، `admin_refund_payment(p_stop)` | القواعد اتقررت 2026-12-15 (تحت). كل عملية بسبب وaudit، والفاتورة الأصلية ما تتعدلش. |
| A3.8 | تطوير صفحة المحلات والفلاتر والبحث، وصفحة Shop Profile 360°، وتأكيد مبسط للعمليات الحساسة. | ✅ في الكود (2026-12-15؛ مستني الـDeploy) | Admin 2.0 §7، §8 (التفاصيل ✅، التبويبات ✅ بـ`admin_shop_activity`؛ الجدول والعمليات الجماعية ⬜)، §9 (sheet التأكيد 🟡) | تبويبات الحجوزات والتقييمات والملاحظات والـaudit لكل محل؛ نفس sheet التأكيد لكل عملية خطرة. |
| A3.9 | رئيسية الأدمن: اليوم، أمس، 7/14/30 يوم، 3/6 شهور، سنة، كل الوقت، ونطاق مخصص؛ مقارنة بالفترة اللي قبلها بتوقيت القاهرة، وتجميع الرسوم للفترات الطويلة. | منفذ على الفرع؛ الإصدار قيد الانتظار | Admin 2.0 §6 (#256: 7/14/30 بس) | `admin_stats(date,date)` يحسب منتصف الليل بتوقيت `Africa/Cairo` ويقارن نافذتين متساويتين، مع تجميع يومي/أسبوعي/شهري وملء الفترات بلا حجوزات؛ اختبارات DB وتقويم وE2E. لم يطبق الترحيل ولم ينشر التطبيق بعد. |
| A3.10 | إحصائيات العملاء والمحلات والحجوزات والباقات والاشتراكات والإيرادات والتسويق والتوثيق والمناطق، برسوم ومهام عاجلة وصحة النظام، **من غير بيانات وهمية**. إيرادات المنصة منفصلة عن مبيعات المحلات، والمتوقع منفصل عن المحصّل. مؤشر حلاقة البيت الملغي يتشال من العرض والتاريخ يفضل. | جزئي | Admin 2.0 §6، §18 (geo ✅)، §29 (صحة النظام ⬜) | كل رقم من RPC بصلاحية؛ اختبار إن مبيعات المحل ما تدخلش إيراد المنصة. |
| A3.11 | تخصيص الكروت، تقارير PDF / Excel / CSV، اختبارات شاملة، توثيق وتسليم، ونشر آمن لما الشروط تكتمل. | ✅ تخصيص الكروت #493، ونقرات الأرقام والموبايل #523، وتصدير CSV / Excel / PDF: كلهم شغالين على Production (اتشافوا 2026-12-17) | R25.2 (تصدير CSV / Excel XML / PDF ✅) | CSV آمن من الـformulas؛ نشر بعد CI والترحيل والتحقق على الإنتاج. |

## تحقق A3.1 (2026-12-14)

فحص قراءة فقط (`begin transaction read only`) على كتالوج الإنتاج `gpqklmywdycqwcrxexgv` والتجريبي `skqqziqnfvfwjjdbqavc`، من `main` عند `3a02127`. سجل الترحيلات: 223/223 `applied` في البيئتين (`db-migrate.cjs --check` و`--check --staging`). CI على `3a02127` نجح (`49181828753`)، والنسخة الاحتياطية الليلية `49197388042` نجحت. `/api/health` رجّع `{"ok":true}` في البيئتين. التطبيق شغال على `554bb89` (PR #418) حسب سجل Railway في [HANDOFF](../HANDOFF.md)؛ PRs #419–#424 توثيق وCSS واختبارات بس.

| البند | PR | الترحيل | الإنتاج | التجريبي | الاختبار |
| --- | --- | --- | --- | --- | --- |
| `register_owner` القديم (9 معاملات) مقفول | #333 | `20261212005745_close_function_grants.sql` | ✅ | ✅ | `db.billing.test.ts` |
| الدوال الجديدة مقفولة افتراضيًا (`postgres`) | #333 | نفسه | ✅ | ✅ | `ANON_FUNCTIONS` (مطابقة كاملة للمجموعة) |
| `sub_state` / `ticket_limit` / `plan_quote_for` / `slot_taken` مقفولة على anon | #333 | نفسه | ✅ | ✅ | `db.billing.test.ts` |
| التذكير المكرر: cron `ehlaqly-reminders` اتشال، `booking_reminders_tick` شغال | #334 | refactor PR 2 | ✅ | ✅ | «duplicate reminders and race fixes (refactor PR 2)» |
| `book()` بيمسك `P0001` بس؛ `shop_team_add` بيقفل صف المحل (حجوزات/إضافات متزامنة) | #334 | refactor PR 2 | ✅ | ✅ | نفس الـdescribe |
| سياسة قراءة `chairs` مش مفتوحة | #334 | refactor PR 2 | ✅ | ✅ | نفس الـdescribe |
| فهرس `tickets_customer` | #335 | refactor PR 3 | ✅ | ✅ | `db.billing.test.ts` |
| إعادة محاولة الإشعارات (cron `ehlaqly-push`) | #336 | refactor PR 4 | ✅ | ✅ | «push delivery retries (refactor PR 4)» |
| البيع Offline: `pos_sell` idempotent بـ`p_key`، الطابور ما يتمسحش إلا برفض حقيقي | #337 | — (كود) | ✅ | ✅ | `offline-sales.test.ts` |
| حماية تسجيل الـalias (`auth_block_alias_signup`) | #339 / #342 | refactor PR 6 | ✅ | ✅ | `db.billing.test.ts` |
| الجلسة: `require_user()` → `require_live_session()` (hint `session_ended`) | — | `20261212000325_session_revoke_check.sql` (آخر نسخة `20261212000344_account_suspend.sql`) | ✅ | ✅ | «devices and sessions»، `session-boot.test.ts` |
| محل ممسوح ما يتوثقش تاني (`shops_deleted_guard`) | — | `20261208000201_admin_delete_account.sql` | ✅ | ✅ | `db.billing.test.ts` |
| Location 2.0 (`shops_search`) | — | `20261212000358_location_system_v2.sql` | ✅ | ✅ | «Location System 2.0» |
| RLS مفعّل على كل جداول `public` | — | — | ✅ | ✅ | — |
| بوابة Subscription V2 مقفولة | — | `subscription_v2.release_gate` | ✅ | ✅ | — |

**الفجوات (كل واحدة متسجلة في مكانها، مش جزء من كود Admin 3.0):**
- الـdefault privileges بتاعة `supabase_admin` في `public` لسه بتدي `anon`/`authenticated` (الترحيل بيكتب warning لأن `postgres` ما يقدرش يغيّرها). **مالهاش أثر حاليًا:** كل الـ802 دالة في `public` ملك `postgres`. تتقفل من لوحة Supabase لو اتعمل فيها دوال بإيد.
- 184 دالة anon تقدر تشغلها: نفس اللي كان قبل #333 بالظبط، وكل واحدة بتتحقق جواها (`require_user` / `require_staff`)؛ المجموعة مقفولة باختبار `ANON_FUNCTIONS`.
- التجريبي عليه cron `ehlaqly-booking-reminders` و`ehlaqly-push` بس (من غير `ehlaqly-hours` وغيرها): مقصود، التجريبي نسخة من غير cron كامل.
- مراجعة حدود Supabase Auth (لوحة)، والتحقق الحي من IP ورا بروكسي Railway، وnonce CSP (مؤجل بقرار المالك): متسجلين في [refactor.md](archive/refactor.md).

## الترتيب المقترح بعد البوابة

A3.1 ← A3.3 ← A3.4 ← A3.2 (مع كل شاشة) ← A3.9 ← A3.10 ← A3.8 ← A3.5 ← A3.6 / A3.7 (بعد القرار المالي) ← A3.11.
جزء واحد في كل فرع وPR، database-first، وكل PR عنوانه `phase 15 / admin 3.0: …` وأول سطر في الوصف `Phase: 15 (Admin dashboard)` مع الـIDs.

## أسئلة مفتوحة للمالك

1. البرومبت الكامل الأقدم بتاع Admin 3.0 (تفاصيل الكروت والتقارير والفلاتر).
2. **A3.6 / A3.7: اتقرر 2026-12-15 (المالك):**
   - مفيش دفع جزئي: المبلغ كامل أو الدفعة تترفض.
   - أيام مجانية: أي أدمن معاه صلاحية المدفوعات لحد 30 يوم في المرة، والأكتر للسوبر أدمن بس. بسبب مكتوب وسجل، من غير فاتورة ولا إيراد.
   - خصم لمحل بعينه: نسبة % لعدد شهور وبسبب، وبعدها يرجع للسعر العادي لوحده. مش بيتجمع مع خصم تاني: الأكبر هو اللي يمشي.
   - استرداد المبلغ كله: الأدمن يختار كل مرة، الاشتراك يكمل لآخر المدة أو يقف دلوقتي. الحجوزات المقبولة تكمل.
   - اختيارات التنفيذ (مش من كلام المالك): الشهور بتتعد بالدفعات الشهرية المؤكدة (1–12)، والنسبة 1–90%، والخصم مش على السنوي ولا على فرق الترقية.
3. ~~A3.3: الكود يظهر للعميل قبل الحجز ولا بعده بس؟~~ **اتقرر 2026-12-14 (المالك): قبل الحجز.** الفرع بياخد كود مستقل (صف `shops` لوحده).
4. الترتيب: Admin 3.0 بعد الريفاكتور 7–10، ولا قبل الأجزاء 8–10؟

## سجل التقدم

| التاريخ | البند | الحالة | الدليل |
| --- | --- | --- | --- |
| 2026-12-12 | A3.1–A3.11 | اتسجلوا | فرع `docs/admin-3-register`، توثيق بس، مفيش كود ولا migration. |
| 2026-12-14 | A3.1 | متحقق في البيئتين | فحص كتالوج للقراءة فقط + سجل الترحيلات 223/223 + CI `49181828753`؛ الجدول في «تحقق A3.1». |
| 2026-12-14 | A3.3 | منفذ ومختبر | `shops.shop_code` من sequence بيبدأ من 1000؛ القديم مترقم بـ`created_at, id`؛ unique؛ trigger بيحط الرقم عند الإضافة ويرفض التعديل (`shop_code_fixed`)؛ مش بيرجع بعد `admin_purge_shop`. الفرع صف `shops` لوحده فبياخد كود لوحده. مفيش grant للمتصفح لحد A3.4 (سؤال المالك 3). |
| 2026-12-14 | A3.3 | مدموج ومطبق | #426 → `73e41eb`، CI `49211758808`. التجريبي: 7 محلات 1000–1006. نسخة احتياطية `49212325613` ثم الإنتاج: 60 محل 1000–1059، من غير تكرار ولا null، بترتيب الإنشاء؛ 0 pending. مفيش نشر تطبيق (مفيش كود بيقرا العمود). |
| 2026-12-14 | A3.4 الجزء 1 | منفذ ومختبر | قرار المالك: العميل يشوف الكود قبل الحجز. `shop_public` و`shops_search` و`admin_search` و`admin_shops` بيرجعوا `shop_code` وبيدوروا بيه (أرقام عربية وإنجليزية عبر `digits_norm`). البحث بالكود بيلاقي المحل حتى لو بعيد، بس بنفس شروط الظهور (مخفي / موقوف / System Only / مقفول / ممسوح ما يطلعش). الكود ظاهر في صفحة المحل (والحلاق بيشوفه في معاينة صفحته) وكارت البحث وبحث الأدمن وقائمة المحلات. **باقي (الجزء 2):** الحجوزات والفواتير والتقارير والمشاركة والدعم. |
| 2026-12-14 | A3.4 الجزء 1 | مدموج ومطبق ومنشور | #430 → `6e67203` (exact-head CI `49214885964` + WebKit). Staging migrated + auto-deployed; live check: cards and shop page carry the code, Arabic-digit code found from 1 km away, a non-listed shop not found. Backup `49215410226`, then production migration (0 pending) and Railway production deploy of `6e67203` (ACTIVE, also ships #427/#428). Production: `/api/nearby?q=١٠٠٠` returns the shop with code 1000; its page shows «كود المحل ١٠٠٠»; Uptime run `49216913275` passed. |
| 2026-12-14 | A3.4 الجزء 2 | منفذ ومختبر | `20261214052730_shop_code_on_bookings_receipts_support.sql`: `my_bookings` و`booking_ticket_info` و`booking_share_view` و`shop_invoice` و`shop_desk_info` و`admin_booking_detail` و`admin_shop_detail` و`support_requester_shop` بيرجعوا `shop_code`. الكود ظاهر في «حجوزاتي» وتذكرة الحجز وصفحة المشاركة وراس الفاتورة وتفاصيل الحجز والمحل عند الأدمن وتذاكر الدعم. التقارير: مفيش تقرير بيطبع بيانات المحل غير الفاتورة، فاتغطت بيها. |
| 2026-12-14 | A3.9 | منفذ على الفرع؛ الإصدار معلق | `feat/admin-a3-9-date-ranges`; 853 Vitest ناجح، TypeScript/build/migration-order ناجحين، وE2E رئيسية الأدمن 1/1 عند 6 عروض وRTL/LTR وlight/dark. PR وStaging/Production migration/deploy/verification لم تكتمل. |

## Admin OS 4.0 — 2026-12-14

Owner approved EHLAQLY ADMIN OS 4.0 on 2026-12-14; see `docs/ADMIN_DASHBOARD.md`. First candidate A4-01/A4-02: preserve #books and books permission, label السيستم, Cairo date presets, guard expense input and concurrent clicks; isolated E2E added. No new financial ledger or schema, no live financial writes; CI and release pending. Server-side idempotency, manual revenue, treasuries, accounting reconciliation and advanced metrics remain subsequent phases.
| 2026-12-14 | A3.4 الجزء 2 | مدموج ومطبق ومنشور | #437 → `dee8b92` (exact-head CI `49220286809`); migration renamed to `20261214052730_shop_code_on_bookings_receipts_support.sql` to sort after other sessions' migrations. Staging migrated (8/8 functions return `shop_code`); backup `49220879848`; production migrated (0 pending, 8/8); Railway production deployed `c2c00af` (ACTIVE); Uptime `49221755959` passed. |
| 2026-12-14 | A3.2 | مدموج ومنشور | #453 → `4cb4ad5`. CI: `static`, `e2e`, `webkit` passed on the exact head; the aggregate `check` job never started because GitHub Actions billing was blocked (2026-12-14 ~15:37 UTC, fixed the same day), so the owner approved merging without it. Railway production deployed (ACTIVE); ehlaqly.com and `/api/health` answer; the live CSS contains `.wrap{flex-wrap:wrap}` and `.admin-main{grid-template-columns:minmax(0,1fr)}`. |
| 2026-12-15 | A3.10 الجزء 1 | فرع وPR، مش منشور | `feat/admin-a3-10-revenue-split`، migration `20261214232416_admin_stats_revenue_split.sql`: دخل احلقلي المحصّل منفصل عن الفواتير اللي لسه مدفوعتش (ومنها اللي بعتوا إثبات) ومنفصل عن مبيعات المحلات نفسها؛ اتشال مؤشر حلاقة البيت من التقرير (البيانات فضلت)؛ اتصلحت تواريخ الرسم («Invalid Date»)؛ «كل الوقت» بيبدأ من أول محل/حجز بدل ١٥٠٠ شهر فاضيين. اتجرب الـSQL على Postgres 16 محلي بكل الـmigrations. باقي: الـCI، الدمج، staging ثم backup ثم production ثم Railway. |
| 2026-12-15 | A3.10 الجزء 2 | PR، مش منشور | الجزء 1 اتدمج (#473). الجزء 2: `admin_ops_summary()` migration `20261214234210_admin_ops_summary.sql`: المحلات حسب الباقة (تجربة/شغال/سماح/منتهي)، مهام عاجلة بتفتح تبويبها (مراجعة محلات، دفعات، دعم من غير رد، أماكن، فترة سماح)، صحة الإشعارات. باقي: إحصائيات التسويق، وتطبيق الـmigrations على staging ثم production ثم Railway. |
| 2026-12-15 | A3.8 الجزء 2 | PR، من غير migration | صفحة المحلات: عرض جدول أو كروت، اختيار محلات وعمل إجراء عليهم مرة واحدة (تفعيل، توثيق، إخفاء، إظهار، تعليق، رجوع) بعد sheet تأكيد واحد فيه العدد والأسماء، وتصدير CSV للي ظاهر. إلغاء الحجز من الإدارة بيسأل قبلها. |
| 2026-12-15 | A3.5 | PR، migration `20261215001651_admin_shop_drafts.sql` | قرار المالك: «باسم الحلاق عادي لحد ما يسجل بنفسه». الأدمن يسجّل محل مستني صاحبه (اسم الحلاق ورقمه، المحافظة والمدينة والعنوان والمكان، والباقة لو عنده صلاحية). المحل مش بيظهر للزباين. لما الحلاق يسجّل بنفس الرقم ويأكده بالكود، بيلاقي كارت «محل مستنيك» ويضغط «ده محلي» فيتعمل المحل باسمه. |


**2026-12-15 — A3.10 marketing integration checkpoint:** #495 invoice follow-up merged as `2138995` after exact-head CI and WebKit succeeded; Railway Staging ran this SHA successfully. #496 private V2 quota quote merged as `4d4ce29` after CI `49475946081` succeeded. Reconciled the existing marketing snapshot on latest main, preserving the quota SQL, prior invoice labels and V2 handoff. Overview displays permission-checked bounded coupon/referral metrics, explicit scope, no estimated acquisition cost, retry and reports. No migration, payment or price changes in this PR. Translation key inspection passed; new CI required. Treasury and V2 quote migration rollout remain separate, production not certified; V2 stays OFF. Next admin work: complete marketing acceptance, confirmed receivables/partial settlement and supplier ledger, then month close, staff/assets, cost monitoring and insights.


**2026-12-15 — #522 admin mobile and KPI navigation (candidate):** mobile header no longer sticky below desktop width; compact cards/search/touch navigation, all 11 overview KPI destinations (permission checked), current pending amount and actionable review-only screen from the same existing RPC, existing confirm/reject/receipt flow preserved, paid history dates and booking source/status/range, shop snapshot filters and browser hash/back/refresh. E2E extends `admin-stats-money` with a synthetic 2900 EGP payment, real tap and review screen. No SQL, live writes or pricing changes. Not locally tested (GitHub DNS unavailable), CI/merge/deploy/device verification pending. Exact count reconciliation still open: capped shop/customer lists, test-shop exclusion in booking history, period-issued pending invoices versus global review queue, shop sales, region/chart/ops/marketing drill-downs and all top-header actions. Customer card currently opens existing customer search, not a paginated customer list. Keep #522 open until these and live mobile acceptance are verified.
