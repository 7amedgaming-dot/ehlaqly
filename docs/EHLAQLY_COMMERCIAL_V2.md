> 2026-12-16 · Phase 12 · #501 / #368. Commercial 2 and 3 complete (100% each). #578 (5ece26b) CI 49892305671, migration 20261216195639 applied Staging → backup 49893686329 → Production. Exact profit and posting verified under rollback on Staging. Signed-in Staging browser acceptance with seed accounts and billing RPCs routed through a rolled-back transaction for a temporary new paid shop: mobile proof and balance refresh, desktop upgrade and renewal. No real money, persisted test shops or legacy changes. Commercial 7 at 85% pending release of 20261216201428. Owner approved Q-06/Q-07. Server catalog, owner, marketing and payment panels, paid badge and separate sponsored slot. Next: CI, Staging, backup, Production, acceptance.

> 2026-12-16 · Phase 12 · R19/R20 · #501 / #368. #572 released at 5c88cd6, including #562 and #565. CI 49887013287 (667f10a) and 49888109240 (main) passed. Staging → encrypted backup 49888331433 → Railway Production 7ce62556. Both environments returned 200 on /api/health, /barbers and /barber. Local tsc, migration order, lint (warnings only), build, 917 tests and 6 checkout cases at each of desktop and mobile passed. QuotaAddon refreshes on focus or request. Subscribe ignores stale coupon replies. Staging SQL rehearsal using owner/admin contexts and a temporary new shop verified all 6 add-on invoice amounts, transfer proof, one grant after repeated approval, alerts at 70/90/100, no overrun or rollover, renewal and upgrade. Rolled back and confirmed the shop was gone. No real transfer or legacy edits. Signed-in acceptance and ledger work completed with #578.

> 2026-12-16 · Commercial 5/6 · Q-08. Marketing catalog 95%, orders 95%. Owner browser fixture covers ordering, WhatsApp URL and refresh. Staging rollback verified owner order, admin approval and documented manual refund. No cash moved. Prior #549 live at 058feed, database guard verified 0/73 enrolled. Owner confirmed Q-01, Q-03 and Q-04, see commercial register.

> 2026-12-16 · R19/R20 · #501. **V2 launched for new shops only**: #563 `dcf8037` + #564 `691cbd7`. 6 plans active and visible. `enroll_new_shops = true`, `v2_enabled = false`. Old shops unchanged. Backup run 49731672144. See [owner decision](archive/SUBSCRIPTION_V2_NEW_SHOPS_ONLY.md).

**2026-12-16 — OVERRIDING OWNER DECISION, V2 NEW SHOPS ONLY:** No changes whatsoever to prelaunch shops, including plan key, pricing, entitlements, trial, renewal, branches and invoices. Previous same-price automatic cutover is CANCELLED; never call `subscription_v2.run_cutover(true)` for production. Global gate stays OFF until cohort-isolated V2 paths are implemented and tested. Details: [SUBSCRIPTION_V2_NEW_SHOPS_ONLY](archive/SUBSCRIPTION_V2_NEW_SHOPS_ONLY.md) and #501. This is a requirement, not a deployed feature.

**Q-02 executable same-price preflight — 2026-12-15:** `scripts/subscription-v2-same-price-preflight.sql` matches full server monthly AND annual quotes to the unique latest private draft, checks source plan family and flags potentially reduced booking/staff/chair/feature entitlements. Executed read-only in both Supabase environments: Production 65 eligible (54 start→start rev2, 10 pro→plus rev2, 1 chain→chain rev2); Staging 13 (1 system→system rev3, 6 start→start, 3 pro→plus, 3 chain→chain including one branch). Zero unmatched/invalid or source mismatches. Rights review flags 65 Production and 12 Staging; these are potential terms reductions, not measured usage conflicts. Gate false both. Still need version-aware migration and atomic preservation/validation, real usage, branch/coupon/invoice regression, cutover tests and backup/restore. No rows changed, no activation. Local git cannot resolve github.com; CI required. #524/#501.

# EHLAQLY_COMMERCIAL_V2 — المرجع الموحد لإنهاء النظام التجاري

أُنشئ 2026-12-15 بطلب المالك. هذا الملف هو **المرجع الموحد** لترتيب وحالة المراحل العشر. التفاصيل تبقى في مصادرها ولا تُكرَّر هنا:
[SUBSCRIPTION_V2_PLAN](SUBSCRIPTION_V2_PLAN.md) · [SUBSCRIPTION_V2_HANDOFF](archive/SUBSCRIPTION_V2_HANDOFF.md) · [EHLAQLY_COMMERCIAL_RULES](EHLAQLY_COMMERCIAL_RULES.md) · [MARKETING_HANDOFF](archive/MARKETING_HANDOFF.md) · [ADMIN_DASHBOARD](ADMIN_DASHBOARD.md) · [ADMIN_3_MASTER_PLAN](ADMIN_3_MASTER_PLAN.md) · [MANUAL_PAYMENT_SYSTEM](MANUAL_PAYMENT_SYSTEM.md) · Issues #501 و#368.

**قرار المالك 16 ديسمبر 2026 — V2 للمحلات الجديدة فقط:** لا نقل ولا تغيير للمحلات القديمة. المحلات الجديدة فقط تُسجَّل على V2 تلقائيًا عند الإنشاء وتشاهد الباقات الست (Startup 300 / Basic 500 / Plus 1000 / Pro 2000 / Business 5000 / System 150). البوابة `enroll_new_shops = true` منذ migration `20261216055527` (#563). البوابة العامة `v2_enabled` مازالت **مقفولة**. #501.

## ثوابت لا تتغير بدون موافقة المالك
- لا تغيير لأي سعر أو حد. الأسعار المعتمدة (14 ديسمبر) في EHLAQLY_COMMERCIAL_RULES §1 و§2 و§3 و§5.
- حقوق المشتركين الحاليين: الفواتير المعلقة بمبلغها الأول، الاشتراك القائم على باقته وشروطه، عرض الإطلاق والكوبونات والدعوات و7 أيام السماح كما هي. العرض للمحلات الجديدة من 31 ديسمبر 2026 (7 أيام مجانًا ثم 50% على أول شهر، ما عدا System Only): [قرار 22 ديسمبر](EHLAQLY_COMMERCIAL_RULES.md).
- بوابة V2 (`subscription_v2.release_gate.v2_enabled`) **مقفولة** بقيد في قاعدة البيانات؛ فتحها يحتاج migration وموافقة المالك على قرار الانتقال.
- الدفع يدوي فقط: Vodafone Cash / InstaPay + رقم المحول + صورة تحويل إجبارية. لا بوابة دفع أونلاين.
- لا تُعلَّم مرحلة «مكتملة» قبل: كود → اختبارات → CI على نفس الـhead → دمج → Staging → نسخة احتياطية → Production → تحقق.

## الحالة (آخر تحديث 2026-12-16)

| # | المرحلة | الحالة | الإنجاز التقديري | ما تبقى |
|---|---|---|---:|---|
| 1 | باقات واشتراكات V2 بالأسعار والحدود المعتمدة | كل المحلات على V2 (#594) بخصومات 10/15/20/25%، وأول شهر مدفوع من السعر الأصلي (#602). بنود 01–11 خلصت (SUBSCRIPTION_V2_PLAN)، وغلطتين اتصلحوا: الترقية بعد الإضافات (#608) والمساعدة/النصوص (#616، #617) | 95% | بند 12: تجربة استرجاع نسخة احتياطية (محتاجة مفتاح المالك) وفحص شاشات الحلاق بحساب مسجل |
| 2 | شراء وإدارة الحجوزات الإضافية | #565 و#572 و#578 منشورة. فواتير وإثبات ومراجعة ورصيد وتنبيهات وانتهاء وقيد مستقل، وفحص بحساب اختبار | 100% | — |
| 3 | واجهات الاشتراكات | #562 و#572، فحص الباقات والتجديد والترقية والدفع والكوبونات والدعوات على الموبايل والكمبيوتر | 100% | — |
| 4 | إزالة Paymob والدفع اليدوي فقط | **مكتمل ومنشور**: #511/#515 (`20261215182708_retire_paymob.sql`)، #514 صورة التحويل إجبارية (`20261215174112`)، لا متغيرات `PAYMOB_*` على Railway، `/api/paymob/*` 404 | 100% | فحص شاشة الدفع بحساب مسجل وإلغاء webhook من لوحة Paymob الخارجية غير مؤكدين؛ التاريخ محفوظ |
| 5 | إعادة تطوير التسويق: إلغاء الحاسبة وعرض أسعار نهائية شاملة | **مدمج ومنشور**: #521 (`4eb7027`)؛ حُذفت حاسبة الإعلانات ونوع الطلب `meta`؛ الكروت تقول «سعر نهائي». باقات «إدارة الصفحات» و«التسويق الشامل» باقية (Q-05). Production على `1229891` | 100% | اتفحص بحساب حلاق حقيقي على Staging (16 ديسمبر). |
| 6 | الطلبات التسويقية والدفع والتواصل عبر واتساب | **مدمج ومنشور** #540 `f9b44c8` (`20261215212633_marketing_orders.sql`): طلب على السيرفر برقم `MZ-…` وسعر ومدة منسوخين من الكتالوج، مفتاح منع تكرار، حد 5 طلبات مفتوحة، «طلباتي التسويقية» مع إلغاء الطلب غير المدفوع، زر واتساب برقم الطلب، لوحة أدمن «طلبات التسويق» (صلاحية `coupons`) تسجّل الدفع والحالة والمواعيد، التنفيذ ممنوع قبل تسجيل الدفع، إشعار للمالك، سجل مراجعة. أُلغي «سجّل استفسار» و`/api/marketing/enquiry` | 100% | الحلاق اتفحص بحساب حقيقي على Staging، قواعد الأدمن اتفحصت بهوية الأدمن الحقيقي، وشاشة الأدمن اتفتحت بحساب المالك على Production (16 ديسمبر). |
| 7 | التوثيق والإعلانات | طلبات ومراجعة الهوية والمحتوى والدفع وشارة مؤقتة وتناوب منفصل للإعلان. #580 منشور (migration على Staging وProduction، Railway ACTIVE)، والمسار اتجرب كامل على Staging (17 ديسمبر)  ، و#619: e2e لشاشة الحلاق في حالتي «جاهز للدفع» (صورة التحويل مطلوبة) و«تم التفعيل» (الشارة والإعلان نشطين) | 100% | — |
| 8 | تحكم الأدمن في الأسعار والباقات والتسويق والمدفوعات | موجود للنظام الحالي: «أسعار الباقات»، حدود الباقات، حسابات الدفع، مراجعة التحويلات، أيام مجانية وخصم محل (A3.7)، ملخص تسويق (A3.10)؛ و#540: طلبات التسويق وتعديل أسعار باقات التسويق (صلاحية `plans.edit`، يسري على الطلبات الجديدة فقط)؛ و#575 `b09f1f1`: قسم «أسعار باقات V2 (المحلات الجديدة)» يعرض الباقات الست وحدودها وأسعار الحجوزات الإضافية ويعدّل السعر (نسخة جديدة من الباقة، القديم محفوظ، سجل مراجعة)؛ و#583 `4758e5a`: تعديل حدود V2 (عملاء/عمال/كراسي) بنسخة جديدة، المحلات في الفترة المجانية تتبعها والمدفوع يفضل على نسخته لحد الدفعة الجاية ؛ و#586 `2db106b`: أسعار التوثيق والإعلانات من «طلبات التوثيق والإعلانات» (`admin_set_promotion_price`) | 100% | لا شيء. اسم الباقة مقصود يفضل من جدول `plans` المشترك؛ المدد والنطاق والسعة قرارات المالك في الكود |
| 9 | توحيد مصادر الأسعار (التطبيق/الموقع/Landing/الفواتير) | الاشتراكات من جدول `plans` فقط. أسعار التسويق انتقلت لجدول `marketing_offers` على السيرفر (#540)؛ قيمة الإعلانات داخل الباقة الشاملة انتقلت لـ`marketing_offers.ad_value_egp` (#575) ويعدلها الأدمن مع السعر؛ كتالوج التوثيق ينتقل للسيرفر مع المرحلة 7 ؛ كتالوج التوثيق على السيرفر في `subscription_v2.promotion_offers` (#580) | 100% | لا شيء |
| 10 | مراجعة واختبار ودمج ونشر وتفعيل | كل إصدار: CI على نفس الـ head، Staging، نسخة احتياطية مشفرة، Production، `--check`. تجارب Staging للترقية والتخفيض والتجديد والإضافات والفروع والعدّاد المتزامن | 80% | تجربة استرجاع (مفتاح المالك)، فحص بالمتصفح بحساب حلاق |

**الإنجاز الكلي التقريبي: 98%** (متوسط المراحل بالتساوي).

## قرارات تجارية معلّقة (تُحسم قبل تفعيل الوظيفة المرتبطة)
| رقم | القرار | يوقف |
|---|---|---|
| Q-01 | معتمد 16 ديسمبر — مزايا المصدر مؤقتًا مع الأسعار والحدود المعتمدة. | قرار المالك |
| Q-02 | معتمد 16 ديسمبر — المحلات الجديدة فقط. لا نقل ولا تغيير للمحلات القديمة. | قرار المالك |
| Q-03 | معتمد 16 ديسمبر — يُحسب حجز QR عند القبول فقط. لا يرجع العدد بالإلغاء أو الغياب ولا رد مالي للحجوزات. | قرار المالك |
| Q-04 | معتمد 16 ديسمبر — رصيد الإضافة ينتهي مع الدورة الشهرية ولا يترحّل. | قرار المالك |
| Q-05 | **محسوم (المالك 15 ديسمبر): باقات «إدارة الصفحات» 1500/3000/5000 تفضل** مع «التسويق الشامل» 3000/6000/15000، بأسعار نهائية. الحاسبة وخيارات الميزانية اليومية 150/200/250/500 ملغاة معها. | — |
| Q-06 | معتمد 16 ديسمبر. كل الشارات 30 يومًا بعد مراجعة الهوية وتأكيد الدفع، بما فيها إدارة الصفحات PRO. | — |
| Q-07 | معتمد 16 ديسمبر. الإعلان المحلي للمحافظة، 5 حملات لكل محافظة و5 لمصر، إعلان واحد بالتناوب المتساوي، مراجعة الهوية والمحتوى وحجز السعة قبل الدفع، لا تداخل لنفس المحل ولا استرداد للإعلان ولا تجديد تلقائي. التجديد والترقية بطلب جديد بعد انتهاء الحملة. | — |
| Q-08 | معتمد 16 ديسمبر — التسويق المدفوع بمراجعة يدوية فقط. توثيق رد المبلغ الفعلي قبل إلغاء الطلب. | قرار المالك |

## ترتيب التنفيذ التالي
1. ~~دمج مرحلة 5~~ تم (#521).
2. #563 و#564 أُطلقا للمحلات الجديدة فقط. ممنوع نقل المحلات القديمة.
3. اكتملت المرحلتان 2 و3 بعد #578.
4. مرحلتا 5 و6 مكتملتان بحسب #571 و#574.
5. اعتُمد القراران Q-06 وQ-07. المرحلة 7 قيد الإصدار.

## السجل
- 2026-12-15: إنشاء الملف. مرحلة 4 مؤكدة منشورة (#515، #520 docs). مرحلة 5: حذف حاسبة الإعلانات ونوع `meta` (فرع `feat/commercial-v2-marketing-final-prices`). الاختبارات المحلية لم تعمل (لا يوجد `node_modules` على الجهاز)؛ الاعتماد على CI.

- 2026-12-15: إعادة دمج أحدث main `05e82f9` في فرع #521 مع الحفاظ على تعديل تسجيل الدخول والسجلين. فحوصات Supabase المباشرة 8/8 في البيئتين، وصفر دوال وفواتير Paymob، ووجود proof guard. Staging: 13 محلًا مؤهلًا و6 pins ناقصة؛ Production: 63 و21 ناقصة؛ 3 فواتير معلقة بكل بيئة دون اختلاف السعر أو نسخة غير محسومة. نجح اختبار capture تحت القفل مع rollback على Staging فقط، دون تغيير البوابة أو البيانات المحفوظة (7 pins / 7 candidates / 2 snapshots). ليس تفعيلًا أو اختبار تنافس اتصالين. لا تعديل للأسعار. CI القديم لم يُعد دليلًا للـhead الجديد؛ الدمج والنشر ما زالا معلقين. نسبة 38% تقدير متساوي الأوزان وليست قياسًا للاختبارات.

- 2026-12-15: PR #521 CI `49620982634` failed 1/122 E2E from ambiguous `getByRole('alert')` matching Next.js route announcer; static passed and WebKit `49620982762` passed. Targeted test locator corrected (`963b7c5`), without changing application behavior. Await fresh exact-head CI/WebKit before merge or deploy; V2 gate remains OFF.

- 2026-12-15: Q-02 locked staging same-price rehearsal passed with intentional rollback and unchanged subscriptions/invoices/private snapshots; no activation. Reconciled main 39c21a8. CI on prior abcfc6b green; new head requires CI. Actual version-bound transition still outstanding.


- 2026-12-15 — Owner correction to public barber landing pricing: `/barbers` no longer derives a misleading starting price from System Only (hero and SEO metadata); booking plans and internal-only plans separated, hidden plans excluded, false all-plan booking benefits removed, monthly/yearly prices still read only from `plans_public`. Regression coverage `e2e/barbers-pricing.spec.ts` uses SSR fixture. Candidate on `fix/barbers-accurate-plan-cards`; CI, merge and Railway deployment not verified. Approved six-plan V2 catalog must replace active public prices only after the tested cutover and release gate; do not publish drafts as purchasable or alter existing invoices/subscriptions. No database writes.

- 2026-12-15: #521 مدمج `4eb7027` بعد CI أخضر على آخر head. Railway Production ACTIVE على `1229891` (#528، يشمل #521)، `/api/health` = ok. لم يُفحص قسم التسويق بحساب مسجل. مرحلة 5 = 90% بانتظار Q-05.

- 2026-12-15: المالك حسم Q-05: باقات «إدارة الصفحات» تفضل. لا تغيير في الكود (هي موجودة بالفعل). مرحلة 5 = 95%، باقي فحص بحساب مسجل.

- 2026-12-15: مرحلة 6 (+ جزء 9 و8) على `feat/marketing-orders`: جدولا `marketing_offers` و`marketing_orders`، 8 دوال، واجهة الحلاق ولوحة الأدمن. الأسعار المزروعة = المعتمدة بالضبط (1500/3000/5000، 3000/6000/15000). محليًا: tsc 0، lint 0 أخطاء، Vitest 886/886، واختبارات DB الجديدة 5. لم يُطبَّق على أي قاعدة بيانات بعد.

- 2026-12-15: #540 مدمج `f9b44c8` (CI أخضر على `ef75f4d`). `20261215212633_marketing_orders.sql`: rehearsal على Staging مع rollback، ثم Staging، ثم backup `ehlaqly-20261215-2149` (run 49655808799)، ثم Production؛ `--check` نظيف في البيئتين. فحص Production للقراءة: 6 أسعار مطابقة، 0 طلبات، الجدول مقفول على المتصفح، anon ممنوع. Railway Production ACTIVE على `#542` (يشمل #540)، المسارات الرئيسية 200.

- 2026-12-16: **إطلاق V2 للمحلات الجديدة فقط.** #563 `dcf8037` (migration `20261216055527_subscription_v2_launch_new_shops.sql`): 6 باقات مفعّلة، 6 offer_versions، `enroll_new_shops = true`. Staging rehearsal مع rollback، ثم Staging، backup run `49731672144`، ثم Production. تحقق: 73 محل قائم بدون تغيير، 0 مسجّل على V2، الباقات الست تظهر لمحل جديد تجريبي (مع rollback). #564 `691cbd7` (migration `20261216061011_subscription_v2_offer_visibility.sql`): إصلاح `plans_public` لإظهار Startup وPlus للزوار (كانتا مخفيتين بسبب `signup_hidden` في offer_versions). الباقات الست تظهر الآن بشكل صحيح على `/barbers` وفي `plans_public(null)`. لا deploy مطلوب (DB فقط). فحص بحساب مسجل وWalkthrough على Staging لم يُنفَّذ بعد.

- 2026-12-16: **فحص مرحلتي 5 و6 بحساب حقيقي على Staging** (حساب الحلاق التجريبي Hamed (test)). مرحلة 5: «المزيد» ← «التسويق» يعرض 6 باقات بأسعار نهائية (1500/3000/5000 و3000/6000/15000) و«سعر نهائي»، بدون حاسبة. مرحلة 6: طلب «إدارة صفحات START» عمل `MZ-4` بـ1500 ج و30 يوم، حالة «جديد» ودفع «لسه»، رابط واتساب على `wa.me/201141036287` فيه رقم الطلب والباقة والسعر والمدة؛ «الغي الطلب» حوّله «اتلغى». قواعد الأدمن على `MZ-4` بهوية الـsuper_admin داخل معاملة اترجعت: يظهر في `admin_marketing_orders`، رفض التنفيذ قبل الدفع، تسجيل الدفع، رفض مسح دفع مسجل، رفض إلغاء طلب مدفوع بدون رد، تنفيذ ثم خلص بعد الدفع، رفض إعادة فتح طلب مقفول؛ الطلب رجع زي ما كان. لم تُفتح شاشة الأدمن بالمتصفح: حساب الأدمن التجريبي ملوش صلاحية على Staging.

- 2026-12-16: شاشة الأدمن «طلبات التسويق» اتفتحت بحساب المالك على Production، عرض فقط: فلتر الحالات الست، ملاحظة «التنفيذ مايبدأش قبل الدفع»، «مفيش طلبات» (مطابق لصفر طلبات في القاعدة)، و«أسعار باقات التسويق» بالأسعار الست 1500/3000/5000 و3000/6000/15000 كلها «متاحة للطلب». لا حفظ ولا تعديل. مرحلة 6 = 100%.

- 2026-12-16: **مرحلتا 8 و9 منشورتان.** #575 مدمج `b09f1f1` (CI أخضر على `de08ccf`). migration `20261216193907_commercial_admin_v2_prices.sql`: rehearsal على Staging مع rollback (أسعار الباقات والعروض والإضافات والتسويق بدون تغيير)، ثم Staging، backup run `49892044586`، ثم Production؛ `--check` نظيف في البيئتين. Production: قيم الإعلانات 1500/3000/10000، أسعار التسويق بدون تغيير، `admin_v2_offers` بهوية الأدمن يعرض 150/300/500/1000/2000/5000 والإضافات 100/200/350/600/1000/1500. Railway Production ACTIVE على #575، وقسم V2 ظاهر في «المدفوعات والباقات» بحساب المالك (عرض فقط، بدون حفظ). لم يتغير أي سعر. باقي: تعديل حدود/اسم V2 من الأدمن، وكتالوج التوثيق وأسعاره مع مرحلة 7.

- 2026-12-17: **حدود V2 من الأدمن.** #583 مدمج `4758e5a` (CI أخضر على `b87d7cb`). migration `20261217191942_admin_v2_offer_limits.sql`: `admin_v2_set_offer_limits` (`plans.edit` + تحقق جديد بالكود)، نسخة جديدة غير قابلة للتعديل + سجل مراجعة. Staging ثم backup `50139037875` ثم Production (طبّق معاه `20261216201428` و`20261217090000` من #580/#582، كانوا على Staging)؛ `--check` نظيف. Production بعد التطبيق: الأسعار والحدود بدون تغيير. لم يُعدَّل أي حد. نشر Railway وشاشة الأدمن لم يتأكدوا من المتصفح (Chrome مش متصل).

- 2026-12-17: **مرحلتا 8 و9 = 100%.** #586 مدمج `2db106b` (CI أخضر على `d883c81`). migration `20261217200046_admin_promotion_prices.sql` (`plans.edit` + تحقق جديد، مضاعفات 50، سجل مراجعة): Staging ثم backup `50146477273` ثم Production؛ `--check` نظيف. Production: الأسعار 200/1000/5000 بدون تغيير، الصلاحيات صح. Railway ACTIVE على #586 (فيه #583). شاشة الأدمن مااتشافتش: جلسة الأدمن في Chrome خرجت.

- 2026-12-17: **مرحلة 7 اتجربت على Staging** (داخل transaction واترجعت؛ المحل اتسجل على V2 جواها بس): المحل التجريبي Hamed (test) مؤهل واللوحة بتعرض 200/1000/5000؛ طلب VERIFIED PRO اتعمل والطلب التاني اترفض؛ الأدمن راجع الهوية والإعلان فبقى `reserved` بسعر 1000؛ بعد تأكيد الدفع بقى `live` بشارة 30 يوم وإعلان 14؛ والإعلان ظهر لزائر في نفس المحافظة. خطوة رفع الإثبات نفسها متغطية في DB tests بتاعة #580. Production: مفيش طلبات، والصلاحيات صح (`promotion_slot` بس متاحة للزوار). الشاشات مااتفحصتش بالمتصفح.

- 2026-12-17: **شاشات الأدمن اتشافت على Production** بحساب المالك (عرض فقط، مفيش حفظ): «أسعار باقات V2» فيها السعر والحدود الثلاثة لكل باقة (#583)، و«طلبات التوثيق والإعلانات» فيها أسعار 200/1000/5000 (#586). كود «VERIFIED PRO+» كان بيظهر معكوس في RTL واتصلح في #592. شاشة الحلاق للتوثيق مااتشافتش على Production (مفيش محل V2 للفريق).

- 2026-12-17: **#581 منشور** `19c733e` (CI أخضر على `d4beee9`): سعر الدفع بيتحسب على السيرفر (`checkout_quote`) بنفس حساب الفاتورة، والطلب المعلّق محمي. اتعمله rebase على main، والـ migration بقى اسمها `20261217205858_checkout_server_quote.sql`. rehearsal على Staging مع rollback (الأسعار بدون تغيير)، ثم backup `50156784684` قبل الدمج، ثم Staging وProduction؛ `--check` نظيف. Production: «الأساسي» 500 كامل و250 لأول شهر مدفوع، للمحل الجديد وللقديم. Railway اتنشر يدويًا (Deploy latest commit). مرحلة 1 فاضل فيها: الصلاحيات الفعلية (03)، الترقية/التخفيض/التجديد الكامل (07)، الإدارة (10) حسب SUBSCRIPTION_V2_PLAN.

- 2026-12-17: **Railway نشر #594** (يدويًا، Deploy latest commit). **بند 08 من SUBSCRIPTION_V2_PLAN خلص**: #597 `2d38a08` تذكيرات أيام السماح (أول يوم وآخر يوم)؛ التنبيهات 80/90/100% وتذكيرات 7/3/1 أيام كانت موجودة وبتغطي V2. Staging، backup `50163216303`، Production؛ `--check` نظيف. مفيش محل في السماح وقت النشر.

- 2026-12-18: **قرار المالك: خصم أول شهر مدفوع (50%) من السعر الأصلي، مش فوق خصم الباقة.** #602 `20aefaf` (`20261217221034_v2_intro_from_list_price.sql`، `subscription_v2.quote_version`). أول شهر: الأساسي 250، بلس 500، الاحترافي 1000، بيزنس 2500؛ بعدها 450/850/1600/3750. rehearsal مع rollback على Staging وProduction (مفيش فواتير معلّقة)، ثم Staging، backup `50171472093`، Production؛ `--check` نظيف؛ `plans_public` على Production بيرجع الأرقام دي.

- 2026-12-18: **مرحلة 1: بند 07 اتأكد** على Staging بمحل منقول (rollback): أول دفع بلس 500، التجديد 850، الترقية لاحترافي في نص المدة 678 بالتناسب وبتتطبق فورًا، التخفيض للأساسي 450 بيتجدول لآخر المدة؛ السعر المعروض = الفاتورة في كل خطوة، والفترة المجانية بتفضل. **بند 03 اتراجع**: مفيش ميزة مربوطة باسم باقة غير `system`، فالمحلات اللي اتنقلت من pro لـ plus مخسرتش حاجة. **بوابة `v2_enabled`** (لسه OFF) مش بتأثر: الـ 73 محل المنقولين مفيش منهم حد محتفظ بحقوق قديمة، فإشعارات «حدود باقتك هتتغيّر» مش لازمة.

- 2026-12-18: **مرحلة 1: بنود 05 و06 اتجربوا** على Staging (rollback). الحجوزات الإضافية مقفولة في الفترة المجانية، وبعد الدفع ٢٥ حجز بـ ٢٠٠ وبتزود الحد بعد تأكيد الأدمن. الفروع مقفولة على بلس وشغالة على بيزنس. **غلطة اتصلحت #608 `114a9c4`**: بعد شراء حجوزات إضافية، الترقية كانت بتحسب الأيام المجانية (بلس لبيزنس ٦٨٢٥ بدل ٢٦٢٠). Production مكانش فيه أي فاتورة إضافات مدفوعة. Staging، backup `50180995037`، Production؛ `--check` نظيف.

- 2026-12-18: **قفل مرحلة 1 تقريبًا.** بند 04: تجربة على Staging باتصالين حقيقيين، الحجز التاني بيستنى القفل وبيترفض عند الحد (٣٠٠/٣٠٠)، ورجعنا Staging زي ما كان. #616 `fb839c5`: الكروت بتقول مبلغ أول شهر مدفوع بدل «بنص السعر». #617 `2a295b2`: المساعدة للباقات الجديدة، والدفع بصورة التحويل، والحجوزات الإضافية؛ Staging، backup `50203160217`، Production. بنود 03–11 اتقفلت. فاضل: تجربة استرجاع نسخة (مفتاح المالك) وفحص بالمتصفح بحساب حلاق.

- 2026-12-18: **مرحلة 7 = 100%.** #619: e2e لشاشة «وثّق وروّج لمحلك» بعد المراجعة (جاهز للدفع، صورة التحويل مطلوبة) وبعد الدفع (الشارة والإعلان نشطين ومرات الظهور)، من غير حساب مسجل. المالك أجّل تجربة استرجاع النسخة الاحتياطية (مفتاحه). الكلي 98%: فاضل استرجاع النسخة (مرحلة 10) وفحص بالمتصفح بحساب حلاق حقيقي (مرحلة 1، بند 12).
