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

الخطة المعتمدة في [BARBER_SMART_HOME_PLAN.md](docs/BARBER_SMART_HOME_PLAN.md): A (#364) وB (#384) وC (#388، وملحق الأمان #389) مدموجة ومنشورة على Staging وProduction. CI الرئيسي #49043877988 أخضر: 825 اختبار وحدة و57 E2E وTypeScript/Lint/Audit/Build. ترحيلا C (`20261212224957` و`20261213000100`) مطبقان في البيئتين؛ Railway Staging `e3132460` وProduction `677086be` Online على SHA `923c015`. مستشار Supabase رجع إلى baseline 43 لتحذيرات search_path. التالي D: جدول المواعيد والأفعال المصرح بها، في PR مستقل. لا تغييرات على الأسعار أو تفعيل Subscription V2.

## المرجع التجاري المعتمد — 2026-12-13

[الأسعار والمميزات والحدود ورحلات الاشتراك والتواصل والدفع](docs/EHLAQLY_COMMERCIAL_RULES.md). اعتمد المالك تنفيذ A–J وL–M من قائمة 13 ديسمبر (149 بند متابعة)، واستبعد K (ربط الأنظمة الخارجية). راجع الموجود قبل التنفيذ، ولا تعِد تنفيذ المدمج. الأولوية لإقفال الطلبات الحالية واختبارها ثم Smart Home D–F، فتح التطبيق والموقع، Subscription V2 ثم #368، Admin 3.0، التسويق والدعم والإشعارات وQR والأمان والإطلاق. الشروط المالية المعلّقة والتفعيل التجاري لا تُتجاوز. المرجع توثيق لا يغيّر أسعار الإنتاج.

## تطوير التسويق والحساب والدعم

تُتابع مراحل الطلب الجديد في [خطة التنفيذ](docs/IMPLEMENTATION_PLAN.md#marketing-and-account-development) مع الحفاظ على قرارات إحلقلي 2.0. لا تدخل تغييرات التسويق في صلاحيات باقات التطبيق الأساسية.

## Subscription V2 — 2026-12-12

New owner pricing/booking targets are registered in [Subscription V2 plan](docs/SUBSCRIPTION_V2_PLAN.md). Phase 01 discovery and read-only preflight are complete; #350, #355, #357 and #360 are merged (including paid-period binding and gated quota/add-on groundwork). Gate remains OFF; phase 02b-2b-2 and phases 03–12 remain open. Do not activate or reprice without the required commercial decisions and release gate. Issue #368 stays deferred until the new catalog/checkout is ready and the owner approves the commercial terms. Legacy prices, existing subscriptions and pending invoices remain unchanged.

- 2026-12-12: V2 #357 merged and fifth migration applied on both DBs; paid-period lifecycle and gated quota/add-on drafts coded (#360, gate OFF). See `docs/SUBSCRIPTION_V2_HANDOFF.md`.

- 2026-12-12 — CI optimization (#365) merged as `e3c4e74`, issue #361 closed. See [setup](docs/SELF_HOSTED_RUNNER_GUIDE.md), [plan](docs/CI_CD_OPTIMIZATION_PLAN.md), [cost report](docs/GITHUB_ACTIONS_COST_REPORT.md) and [handoff](docs/CI_CD_OPTIMIZATION_HANDOFF.md).


- 2026-12-12 — Owner requested independent branded A4 door QR poster. Branch fix/door-qr-a4-poster: separates QR from thermal receipt print, official logo, actual shop link/referral parameter, vector QR with four-module quiet zone, clear steps, Arabic/English, isolated single-sheet print, Playwright PDF regression. No subscription screen/pricing changes (issue #368 deferred). CI and release verification pending.
