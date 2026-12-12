# خطة تنفيذ إحلقلي 2.0

[الخطة المعتمدة](docs/EHLAQLY_V2_MASTER_PLAN.md) · [حالة القرارات الـ92](docs/IMPLEMENTATION_STATUS.md) · [خطة الريفاكتور](docs/refactor.md) · [Admin Dashboard 3.0](docs/ADMIN_3_MASTER_PLAN.md).

نفذ جزءًا واحدًا من مرحلة المستودع في كل فرع وPR وفق `AGENTS.md`. حدّث السجلين بعد اختبار كل جزء. افحص `origin/main` والفروع وطلبات الدمج مجددًا قبل كل مرحلة.

| الترتيب | مسار العمل | جزء العمل ومعيار الانتقال |
| --- | --- | --- |
| 1 | التصميم والهوية | قرار 46 بتحديثه الأخير، Montserrat Arabic Bold للعربية والإنجليزية. |
| 2 | الصلاحيات والدور | قرارات 4، 7–9، 69. الدور يفضل في Pro وBusiness زي ما هو (قرار المالك 7 ديسمبر 2026)؛ مفيش تغيير في الصلاحيات. |
| 3 | الدخول والتجهيز ولوحة الإدارة | قرارات 1–6، 10–17، 21–23، 26–31، 41–44. الأولوية لاستئناف التسجيل وعرض الإدارة المبسط دون توسيع الصلاحيات. |
| 4 | المعاملات والحسابات | قرارات 18–20، 24–25، 32، 35–39، 53. غطّ البيع السريع، الجزئي للمديونية، والتكرار والتصحيح والمزامنة لكل نوع عملية. |
| 5 | تطبيق العميل والحجوزات | قرارات 33–34، 40، 54، 65–72. حافظ على الخدمة الاختيارية، واعزل تذكرة الحجز عن QR المحل. |
| 6 | الاشتراكات وتجربة الاستخدام | قرارات 44–45، 47–52، 55–64. قارن الأسعار والحدود مع خط الأساس من قاعدة البيانات. |
| 7 | الأمان والأداء والإصدار | قرارات 73–75. اختبارات متكاملة على بيانات معزولة، تحقق مصرح من الإعدادات والنسخ والاستعادة والرجوع، ثم إثبات الإصدار المنشور. |
| 8 | خطة الريفاكتور (10 أجزاء) | [refactor.md](docs/refactor.md) و[نقطة الاستئناف](docs/REFACTOR_HANDOFF.md). جزء واحد في كل PR؛ التجريبي قبل الإنتاج. شغالة (2026-12-12). |
| 9 | Admin Dashboard 3.0 | A3.1–A3.11 في [ADMIN_3_MASTER_PLAN.md](docs/ADMIN_3_MASTER_PLAN.md). مسجّلة بس (2026-12-12). تبدأ بعد بوابة البدء في الملف: الريفاكتور، والتحقق من الإصلاحات الحرجة (A3.1)، وقرارات المالك المالية لـA3.6 / A3.7. |

## Barber Smart Home — 2026-12-13

الخطة المعتمدة في [BARBER_SMART_HOME_PLAN.md](docs/BARBER_SMART_HOME_PLAN.md): A (#364) وB (#384) مدموجان ومنشوران على Staging وProduction. B اتقفل على `08feb838` بعد CI أخضر (821 اختبار وحدة و56 E2E). التالي C — تخصيص كروت الرئيسية والمفضلة، ثم D وE وF، جزء واحد في كل PR. لا تغييرات على الأسعار أو تفعيل Subscription V2.

## تطوير التسويق والحساب والدعم

تُتابع مراحل الطلب الجديد في [خطة التنفيذ](docs/IMPLEMENTATION_PLAN.md#marketing-and-account-development) مع الحفاظ على قرارات إحلقلي 2.0. لا تدخل تغييرات التسويق في صلاحيات باقات التطبيق الأساسية.

## Subscription V2 — 2026-12-12

New owner pricing/booking targets registered in [Subscription V2 plan](docs/SUBSCRIPTION_V2_PLAN.md). Phase 01 discovery and read-only preflight complete; phases 02a, 02b-1 and 02b-2a merged and deployed (#350); gate OFF. #355 invoice observations merged and deployed; next private versioned quotes and target revision capture coded and staging rollback tests passed; CI, settlement/renewal lifecycle and commercial activation pending. Continue from [Subscription V2 handoff](docs/SUBSCRIPTION_V2_HANDOFF.md) after coordinating the existing refactor gate. Legacy prices, existing subscriptions and pending invoices remain unchanged.

- 2026-12-12: V2 #357 merged and fifth migration applied on both DBs; paid-period lifecycle and gated quota/add-on drafts coded (#360, gate OFF). See `docs/SUBSCRIPTION_V2_HANDOFF.md`.

- 2026-12-12 — CI optimization (#365) merged as `e3c4e74`, issue #361 closed. See [setup](docs/SELF_HOSTED_RUNNER_GUIDE.md), [plan](docs/CI_CD_OPTIMIZATION_PLAN.md), [cost report](docs/GITHUB_ACTIONS_COST_REPORT.md) and [handoff](docs/CI_CD_OPTIMIZATION_HANDOFF.md).


- 2026-12-12 — Owner requested independent branded A4 door QR poster. Branch fix/door-qr-a4-poster: separates QR from thermal receipt print, official logo, actual shop link/referral parameter, vector QR with four-module quiet zone, clear steps, Arabic/English, isolated single-sheet print, Playwright PDF regression. No subscription screen/pricing changes (issue #368 deferred). CI and release verification pending.
