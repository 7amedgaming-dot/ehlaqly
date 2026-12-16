> 2026-12-16 · Commercial 5/6 · Q-08. Marketing catalog 95%, orders 95%. Owner browser fixture covers ordering, WhatsApp URL and refresh. Staging rollback verified owner order, admin approval and documented manual refund. No cash moved. Prior #549 live at 058feed, database guard verified 0/73 enrolled. Owner confirmed Q-01, Q-03 and Q-04, see commercial register.

> 2026-12-16 · R19/R20 · #501. Guard #547 merged. New-shop enrollment migration 20261216033824 and PGlite regression added. Enrollment remains OFF. 0 of 6 new plans publicly activated (0%). No change to overall completion. The prior migration of prelaunch shops is cancelled. See [owner decision](SUBSCRIPTION_V2_NEW_SHOPS_ONLY.md).

**2026-12-16 — OVERRIDING OWNER DECISION, V2 NEW SHOPS ONLY:** No changes whatsoever to prelaunch shops, including plan key, pricing, entitlements, trial, renewal, branches and invoices. Previous same-price automatic cutover is CANCELLED; never call `subscription_v2.run_cutover(true)` for production. Global gate stays OFF until cohort-isolated V2 paths are implemented and tested. Details: [SUBSCRIPTION_V2_NEW_SHOPS_ONLY](SUBSCRIPTION_V2_NEW_SHOPS_ONLY.md) and #501. This is a requirement, not a deployed feature.

**Q-02 executable same-price preflight — 2026-12-15:** `scripts/subscription-v2-same-price-preflight.sql` matches full server monthly AND annual quotes to the unique latest private draft, checks source plan family and flags potentially reduced booking/staff/chair/feature entitlements. Executed read-only in both Supabase environments: Production 65 eligible (54 start→start rev2, 10 pro→plus rev2, 1 chain→chain rev2); Staging 13 (1 system→system rev3, 6 start→start, 3 pro→plus, 3 chain→chain including one branch). Zero unmatched/invalid or source mismatches. Rights review flags 65 Production and 12 Staging; these are potential terms reductions, not measured usage conflicts. Gate false both. Still need version-aware migration and atomic preservation/validation, real usage, branch/coupon/invoice regression, cutover tests and backup/restore. No rows changed, no activation. Local git cannot resolve github.com; CI required. #524/#501.

# EHLAQLY_COMMERCIAL_V2 — المرجع الموحد لإنهاء النظام التجاري

أُنشئ 2026-12-15 بطلب المالك. هذا الملف هو **المرجع الموحد** لترتيب وحالة المراحل العشر. التفاصيل تبقى في مصادرها ولا تُكرَّر هنا:
[SUBSCRIPTION_V2_PLAN](SUBSCRIPTION_V2_PLAN.md) · [SUBSCRIPTION_V2_HANDOFF](SUBSCRIPTION_V2_HANDOFF.md) · [EHLAQLY_COMMERCIAL_RULES](EHLAQLY_COMMERCIAL_RULES.md) · [MARKETING_HANDOFF](MARKETING_HANDOFF.md) · [ADMIN_DASHBOARD](ADMIN_DASHBOARD.md) · [ADMIN_3_MASTER_PLAN](ADMIN_3_MASTER_PLAN.md) · [MANUAL_PAYMENT_SYSTEM](MANUAL_PAYMENT_SYSTEM.md) · Issues #501 و#368.

**قرار المالك 15 ديسمبر 2026 — انتقال المحلات الحالية بنفس سعر الباقة:** عند إطلاق V2 ينتقل كل محل قائم إلى الباقة الجديدة المطابقة لسعر اشتراكه الأساسي المتكرر (وليس الاسم القديم أو مبلغ العرض المؤقت): `system` → System Only (150/1500)، `start` → Basic (500/5000)، `pro` → Plus (1000/10000)، `chain` → Business (5000/50000)، جنيه شهري/سنوي. لا نقل تلقائي إلى Startup أو Pro الجديد. لا تغيير للدورة أو تاريخ الانتهاء أو الفواتير المعلقة أو الخصومات والعروض أو الرصيد؛ احفظ الاستحقاقات المدفوعة والحجوزات المؤكدة، وافحص تجاوز الحدود/العمال والفروع والاشتراكات الخاصة بلا تطابق قبل النقل، دون حذف أو رسوم أو تخفيض صامت. سياسة الوجهة السعرية Q-02 معتمدة؛ تاريخ وحدّ الانتقال الفني واختبارات الأمان والنسخ والاسترجاع لازمة قبل التفعيل. الفحص المباشر للإنتاج: 53 start، 10 pro، 1 chain، كلها trial (64 سجل اشتراك)، صفر system حاليًا؛ هذه أعداد معاينة وليست قائمة نقل ثابتة. السعر الأساسي من عرض السيرفر، لا من مبلغ فاتورة مخفضة. #501. لا تعديل مباشر للبيانات أو فتح البوابة.

## ثوابت لا تتغير بدون موافقة المالك
- لا تغيير لأي سعر أو حد. الأسعار المعتمدة (14 ديسمبر) في EHLAQLY_COMMERCIAL_RULES §1 و§2 و§3 و§5.
- حقوق المشتركين الحاليين: الفواتير المعلقة بمبلغها الأول، الاشتراك القائم على باقته وشروطه، عرض الإطلاق والكوبونات والدعوات و7 أيام السماح كما هي.
- بوابة V2 (`subscription_v2.release_gate.v2_enabled`) **مقفولة** بقيد في قاعدة البيانات؛ فتحها يحتاج migration وموافقة المالك على قرار الانتقال.
- الدفع يدوي فقط: Vodafone Cash / InstaPay + رقم المحول + صورة تحويل إجبارية. لا بوابة دفع أونلاين.
- لا تُعلَّم مرحلة «مكتملة» قبل: كود → اختبارات → CI على نفس الـhead → دمج → Staging → نسخة احتياطية → Production → تحقق.

## الحالة (آخر تحديث 2026-12-15)

| # | المرحلة | الحالة | الإنجاز التقديري | ما تبقى |
|---|---|---|---:|---|
| 1 | باقات واشتراكات V2 بالأسعار والحدود المعتمدة | كتالوج خاص (6 مسودات) + تثبيت شروط الحاليين + فترات مدفوعة + دورة يوم الاشتراك، منشور في القاعدتين والبوابة OFF | 45% | 02b-2b-2b-2 (cutover ذري)، 03 صلاحيات فعلية، 07 ترقية/تخفيض/تجديد، 10 إدارة، 12 انتقال (SUBSCRIPTION_V2_PLAN) |
| 2 | شراء وإدارة الحجوزات الإضافية | أسعار الإضافات الست في القاعدتين (مسودة)، عدّاد ذري وتنبيهات 70/90/100 خلف البوابة | 25% | طلب إضافة بلقطة سعر، فاتورة نوع منفصل، إثبات تحويل، اعتماد أدمن، رصيد مرة واحدة لكل فرع/دورة، واجهة |
| 3 | إعادة تصميم واجهات الاشتراك والتجديد والدفع (#368) | لم يبدأ عمدًا: مربوط بجاهزية 1 و2 | 0% | الباقات أولًا، كروت قابلة للتوسيع، شرح الدفع، الكوبون أسفل، الدعوات آخر الصفحة |
| 4 | إزالة Paymob والدفع اليدوي فقط | **مكتمل ومنشور**: #511/#515 (`20261215182708_retire_paymob.sql`)، #514 صورة التحويل إجبارية (`20261215174112`)، لا متغيرات `PAYMOB_*` على Railway، `/api/paymob/*` 404 | 100% | فحص شاشة الدفع بحساب مسجل وإلغاء webhook من لوحة Paymob الخارجية غير مؤكدين؛ التاريخ محفوظ |
| 5 | إعادة تطوير التسويق: إلغاء الحاسبة وعرض أسعار نهائية شاملة | **مدمج ومنشور**: #521 (`4eb7027`)؛ حُذفت حاسبة الإعلانات ونوع الطلب `meta`؛ الكروت تقول «سعر نهائي». باقات «إدارة الصفحات» و«التسويق الشامل» باقية (Q-05). Production على `1229891` | 95% | نجح اختبار حساب مالك محاكى بالمتصفح. يتبقى تحقق بحساب حقيقي. |
| 6 | الطلبات التسويقية والدفع والتواصل عبر واتساب | **مدمج ومنشور** #540 `f9b44c8` (`20261215212633_marketing_orders.sql`): طلب على السيرفر برقم `MZ-…` وسعر ومدة منسوخين من الكتالوج، مفتاح منع تكرار، حد 5 طلبات مفتوحة، «طلباتي التسويقية» مع إلغاء الطلب غير المدفوع، زر واتساب برقم الطلب، لوحة أدمن «طلبات التسويق» (صلاحية `coupons`) تسجّل الدفع والحالة والمواعيد، التنفيذ ممنوع قبل تسجيل الدفع، إشعار للمالك، سجل مراجعة. أُلغي «سجّل استفسار» و`/api/marketing/enquiry` | 95% | اختبارات قاعدة البيانات والتسويق نجحت في بيئة الاختبار. يتبقى تحقق دخول فعلي للحلاق والأدمن. |
| 7 | التوثيق والإعلانات داخل إحلقلي | كتالوج معاينة فقط (VERIFIED / PRO / PRO+)، مخفي عن العامل وiOS وSystem | 10% | قرارات Q-06/Q-07 ثم: طلب، مراجعة هوية، شارة بمدة، إعلان موسوم بنطاق وسعة |
| 8 | تحكم الأدمن في الأسعار والباقات والتسويق والمدفوعات | موجود للنظام الحالي: «أسعار الباقات»، حدود الباقات، حسابات الدفع، مراجعة التحويلات، أيام مجانية وخصم محل (A3.7)، ملخص تسويق (A3.10)؛ و#540: طلبات التسويق وتعديل أسعار باقات التسويق (صلاحية `plans.edit`، يسري على الطلبات الجديدة فقط) | 50% | إدارة مسودات V2 والإضافات، إدارة أسعار التسويق والتوثيق، طلبات التسويق |
| 9 | توحيد مصادر الأسعار (التطبيق/الموقع/Landing/الفواتير) | الاشتراكات من جدول `plans` فقط. أسعار التسويق انتقلت لجدول `marketing_offers` على السيرفر (#540)؛ قيمة الإعلانات داخل الباقة الشاملة وكتالوج التوثيق ما زالا في TS | 70% | نقل كتالوج التوثيق مع مرحلة 7؛ قيمة الإعلانات داخل الباقة الشاملة |
| 10 | مراجعة واختبار ودمج ونشر وتفعيل | كل مرحلة تُنشر لوحدها؛ التفعيل التجاري لـV2 لم يحدث | 0% | قرار الانتقال، نسخة واسترجاع، قبول Staging، فتح البوابة بـmigration، تحقق Production |

**الإنجاز الكلي التقريبي: 47%** (تقريبًا، متوسط المراحل بالأوزان المتساوية؛ تقدير وليس قياسًا).

## قرارات تجارية معلّقة (تُحسم قبل تفعيل الوظيفة المرتبطة)
| رقم | القرار | يوقف |
|---|---|---|
| Q-01 | معتمد 16 ديسمبر — مزايا المصدر مؤقتًا مع الأسعار والحدود المعتمدة. | قرار المالك |
| Q-02 | معتمد 16 ديسمبر — المحلات الجديدة فقط. لا نقل ولا تغيير للمحلات القديمة. | قرار المالك |
| Q-03 | معتمد 16 ديسمبر — يُحسب حجز QR عند القبول فقط. لا يرجع العدد بالإلغاء أو الغياب ولا رد مالي للحجوزات. | قرار المالك |
| Q-04 | معتمد 16 ديسمبر — رصيد الإضافة ينتهي مع الدورة الشهرية ولا يترحّل. | قرار المالك |
| Q-05 | **محسوم (المالك 15 ديسمبر): باقات «إدارة الصفحات» 1500/3000/5000 تفضل** مع «التسويق الشامل» 3000/6000/15000، بأسعار نهائية. الحاسبة وخيارات الميزانية اليومية 150/200/250/500 ملغاة معها. | — |
| Q-06 | مدة التوثيق في VERIFIED PRO وPRO+، ومدة ميزة التوثيق في باقة إدارة الصفحات PRO | مرحلة 7 |
| Q-07 | نطاق الإعلان المحلي (مسافة/محافظة)، السعة، تداخل الحملات، الاسترداد | مرحلة 7 |
| Q-08 | معتمد 16 ديسمبر — التسويق المدفوع بمراجعة يدوية فقط. توثيق رد المبلغ الفعلي قبل إلغاء الطلب. | قرار المالك |

## ترتيب التنفيذ التالي
1. ~~دمج مرحلة 5~~ تم (#521).
2. مرحلة 1: cutover ذري للمرشحين تحت قفل الفوترة (#501 البند الأول) — البوابة تبقى OFF.
3. مرحلة 2: طلب إضافة + فاتورة + اعتماد + رصيد (#501 البند الثاني).
4. مرحلة 3 (#368) بعد جاهزية 1 و2، ثم استكمال مرحلة 5.
5. مرحلة 6: الطلبات والتواصل عبر واتساب، مع تقديم الجزء اللازم من كتالوج السيرفر كاعتمادية فقط؛ مرحلة 7 بعد Q-06/Q-07، ثم 8 و9 و10.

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
