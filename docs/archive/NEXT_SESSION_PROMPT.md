# احلقلي: برومبت الجلسة الجاية (لأي AI)

> انسخ الملف ده كأول رسالة لأي وكيل (Claude Code أو Codex أو Cursor أو غيرهم) عنده صلاحية على
> https://github.com/7amedgaming-dot/ehlaqly
> آخر تحديث: 2026-12-13 (Africa/Cairo). الحالة بتتغير أسرع من الدوكس، فاعتمد على GitHub وRailway ودفتر الترحيلات، مش على التواريخ اللي هنا.

## 1. انت مين

- بتكمّل مشروع احلقلي، تطبيق حجز حلاقين في مصر. الموقع الحي https://ehlaqly.com على Railway، والداتابيز Supabase. فيه staging كمان (`docs/ROLLBACK_PLAN.md`، `docs/railway.md`).
- المالك بيتكلم مصري: رد بالعربي المصري، قصير وواضح.
- ما تبدأش من الصفر وما تكررش حاجة اتعملت. كمّل من آخر نقطة مثبتة على GitHub.
- لو مش قادر توصل للمستودع أو لأداة (`gh`، Railway، الداتابيز)، قول كده بوضوح، وما تدّعيش إنك قريت أو نفذت.

## 2. اقرا بالترتيب ده قبل أي حاجة

1. `AGENTS.md` (قواعد كل الوكلاء، وهي الأعلى لو فيه تعارض) و`CLAUDE.md`.
2. `HANDOFF.md`: نقطة الاستئناف.
3. المرحلة الشغالة دلوقتي:
   - `docs/BARBER_SMART_HOME_PLAN.md` — A/B/C مدموجة ومنشورة. ابدأ Package D (Booking timeline and actions) في PR مستقل، بعد مراجعة `shop_dashboard` والوظائف الحالية وصلاحياتها.
   - `docs/refactor.md` و`docs/REFACTOR_HANDOFF.md` — الريفاكتور اتقفل على مستوى الكود؛ المتبقي مراجعة Auth rate limits من حساب له صلاحية وقرار CSP المؤجل.
4. بعد Smart Home C–F: استكمل Subscription V2 من `docs/SUBSCRIPTION_V2_HANDOFF.md` مع إبقاء gate OFF؛ #360 مدموج، والمرحلة 02b-2b-2 و03–12 لسه مفتوحة. Issue #368 مؤجل لحد ما الكتالوج والـcheckout يجهزوا والموافقة التجارية تتأكد. بعد بوابة الريفاكتور ابدأ Admin Dashboard 3.0 من `docs/ADMIN_3_MASTER_PLAN.md`.
5. السجلات:
   - `plan.md`
   - `docs/MASTER_REQUIREMENTS.md`
   - `docs/REMAINING_EXECUTION_PLAN.md`
   - `docs/IMPLEMENTATION_STATUS.md`
   - `docs/PROGRESS_TRACKER.md`
   - `docs/IMPLEMENTATION_PLAN.md` (فيه التعارضات D-01–D-04)
6. `README.md` و`README.ar.md` و`.env.example` (أسماء المتغيرات بس) و`docs/railway.md`.

## آخر نقطة مؤكدة — 2026-12-13
- Main: `923c0151154d91e8085953d1884a490c190958e7`. Smart Home A (#364), B (#384), C (#388) and C security follow-up (#389) are merged.
- Main CI #49043877988 passed: 87 Vitest files / 825 tests, 57 Playwright E2E, TypeScript, lint, audit and production build.
- Migrations `20261212224957_barber_home_modules.sql` and `20261213000100_home_module_helper_search_path.sql` are applied in Staging and Production. Both ledgers contain them; do not remove the historical extra Staging ledger row.
- Railway Staging `e3132460-bdbb-431b-8d65-ea4dfb053158` and Production `677086be-7a36-42ba-8921-8263cdf0a655` report SUCCESS/Online on the same `923c015` SHA; no pending Railway work or service warnings.
- Supabase security advisor `function_search_path_mutable` is 43 in both environments (same as the Production baseline before C); internal helper execution is denied to anon/authenticated, and `shop_home_modules_set` is authenticated-only. RLS remains enabled on `shop_home_prefs`.
- Latest encrypted backup workflow #49024579829 succeeded; restore drill is documented 2026-12-08. Manual production UI walkthrough was not separately available in this session; CI E2E and Railway health are verified.
- Subscription V2 remains OFF; phases 02b-2b-2 and 03–12 are open. Issue #368 is the only open GitHub issue and explicitly waits for V2 catalog/checkout readiness plus commercial approval. Do not implement its UI early.
- Staging has a previously recorded `account_deletions_due` `Invalid API key` issue; confirm whether still present before relying on staging deletion-flow tests. Never expose `SUPABASE_SERVICE_ROLE_KEY`.

بعدها افحص:
- `git status` و`git log origin/main`
- `gh pr list` وآخر SHA لطلب #388
- أحدث CI على نفس SHA بالضبط
- آخر deployment على Railway والـSHA بتاعه
- `node scripts/db-migrate.cjs --check` من `main` محدّث

وما تتجاهلش أي فرع أو PR مفتوح.

## 3. الحالة وقت كتابة الملف (اتأكد منها بنفسك)

- **Smart Home C:** #388 and security follow-up #389 are merged. The feature stores per-person/per-shop module order and visibility, keeps «كل الأقسام» permanent, reuses permission-filtered favorites, and keeps simple/full presentation-only.
- **التحقق:** Main CI #49043877988 passed: 87 Vitest files / 825 tests, 57 Playwright E2E, TypeScript, lint, audit and build. Earlier strict-mode E2E locator was fixed before merge.
- **قاعدة البيانات:** migrations `20261212224957_barber_home_modules.sql` and `20261213000100_home_module_helper_search_path.sql` are applied to Staging and Production. Helper search_path advisor count is back to 43; helper functions are closed to browser roles; setter is authenticated-only; `shop_home_prefs` RLS is enabled.
- **النشر:** Railway Staging `e3132460` and Production `677086be` are SUCCESS/Online on main `923c015`; no pending Railway work. Manual browser walkthrough was not separately performed; CI E2E and service health are verified.
- **Smart Home A/B:** #364 and #384 are merged and deployed; do not repeat them. Next is Package D in a new independent PR.
- **Subscription V2:** #360 مدموج؛ gate OFF. لا تغيّر الأسعار أو الاشتراكات القائمة ولا تفعّل V2 قبل بوابة الإطلاق والموافقة التجارية.
- **Issue #368:** مؤجل بنصه حتى يجهز V2 catalog/checkout وتتم الموافقة على الشروط التجارية؛ لا تنفذ UI الخاص به الآن.
- **Refactor:** مغلق على مستوى الكود. مراجعة Auth rate limits تحتاج صلاحية لوحة Supabase؛ CSP nonce مؤجل بقرار سابق.
- **Admin Dashboard 3.0:** لا يبدأ قبل A3.1 وبوابة الريفاكتور وقرارات المال من المالك.
- **مشكلة Staging سابقة:** `account_deletions_due` مع `Invalid API key`؛ ليست من Package C، ولا تظهر في Production.
## 4. طريقة الشغل (من `AGENTS.md`، ملخص)

1. فرع جديد من `origin/main` لكل جزء، وPR واحد. ممنوع push على `main`، وممنوع force push، وممنوع rebase لفرع اتبعت.
2. Database أولًا:
   - `node scripts/new-migration.cjs <name>`
   - `node scripts/db-map.cjs NAME` قبل أي تعديل على دالة.
   - ممنوع تعدّل migration اتطبقت.
   - الدوال الجديدة مقفولة، وتدي `grant execute` بالاسم.
   - RLS على كل جدول.
3. ممنوع تكتب سعر في الكود (جدول `plans`). كل قاعدة عمل تتكتب في SQL.
4. الفحوص الأربعة لازم تعدي:
   ```bash
   npx tsc --noEmit -p .
   npx vitest run
   NEXT_TELEMETRY_DISABLED=1 npx next build
   node scripts/migration-order.cjs check origin/main
   ```
   ومعاها اختبارات DB وe2e وresponsive اللي الجزء محتاجها. سجّل الأوامر والنتايج الفعلية.
5. حدّث كل ملفات الخطة في نفس الـPR. عنوان الـPR يبدأ بالمرحلة، وأول سطر في الوصف `Phase: …`. **مفيش أي توقيع AI** (لا `Co-Authored-By` ولا غيره).
6. الدمج بعد CI أخضر بس (squash). الترحيلات من `main` محدّث، التجريبي الأول وبعده الإنتاج.
7. **النشر:** افحص Railway والـSHA المنشور فعلًا. ما تفترضش إن النشر تلقائي أو إنه نجح.
8. أي فشل مش مفهوم أو خطر على البيانات: اتبع §5 في `AGENTS.md` (عمك ماهر).

## 5. قرارات المالك الثابتة

- **الخط والشكل:**
  - Montserrat Arabic Bold بالعربي والإنجليزي.
  - الوضع الفاتح «احترافي» هو الافتراضي.
  - الأزرار الأساسية زرقا (`--accent`).
- **الباقات:**
  - الأربعة زي ما هي، وأسعارها وحدودها من `plans` بس.
  - الدور في Pro وBusiness (قرار 2026-12-07، شوف D-02).
  - System Only ما يظهرش للعملاء.
- **الدفع:** يدوي بس (فودافون كاش وإنستاباي). Paymob متأجل.
- **ملغي:** حلاقة البيت، QR على تذكرة الحجز، كود الخصم في فاتورة المحل، استهلاك المستلزمات، محلات Google في رئيسية العميل.
- **مفيش زرار «اتصال» عام** في صفحة المحل.
- **الريفاكتور جزء 6:** أكواد +20 بس، والباسورد الجديد 8 حروف على الأقل، والباسوردات القديمة تفضل شغالة.
- **محتاج «أيوه» صريحة من المالك قبل:**
  - مسح بيانات التجربة (R28.2).
  - أي hard delete.
  - أي تكلفة أو ترقية مدفوعة.
  - أي قرار مالي جديد (A3.6 / A3.7).

## 6. أمان

- ممنوع تطبع أو تكتب أو تعمل commit لمفاتيح أو توكنز أو روابط داتابيز أو باسوردات أو بيانات عملاء.
- ممنوع أي سر في `NEXT_PUBLIC_*`.
- ما تطلبش أسرار في الشات.
- مفيش معاملات فلوس حقيقية، ومفيش اختبار مدمّر على الإنتاج. على الإنتاج فحوص قراءة بس، أو سكريبت يمسح كل اللي بيعمله.

## 7. الخطوة الجاية بالظبط

1. ابدأ Package D من `main` الحالي في فرع جديد وPR مستقل. راجع `shop_dashboard`، تعريفات التذاكر، ربط الكراسي/العاملين، ووظائف الوصول/الوصول للمحل/بدء الخدمة/الشات قبل اختيار أي API.
2. نفّذ جدول مواعيد كاملًا من بيانات حقيقية فقط: التاريخ والوقت الصحيحان بتوقيت `Africa/Cairo`، الحالة الفعلية، الحلاق/العامل المعيّن إن وجد، والعدّ التنازلي. لا تفترض حلاقًا معيّنًا ولا تخترع موعدًا أو صورة.
3. أظهر أفعال الوصول/بدء الخدمة/الشات فقط عندما تسمح حالة الحجز وصلاحية المستخدم؛ اعتمد على RPCs الحالية التي تتحقق من السيرفر، وأضف RPC/migration فقط إذا لم يوجد عقد مناسب. أضف اختبارات صلاحيات/حالات وحالات فارغة وPlaywright.
4. شغّل TypeScript وVitest وlint وaudit وbuild وmigration-order وE2E؛ حدّث ملفات الخطة والـhandoff في نفس PR. لا تدمج إلا بعد exact-head CI أخضر.
5. بعد الدمج طبّق أي migration من `main` المحدّث، وانشر Staging ثم Production وتحقق من SHA والصحة قبل بدء Package E. C لا يحتاج إعادة تنفيذ.
6. Issue #368 يظل مؤجلًا حتى اكتمال Subscription V2 catalog/checkout والموافقة التجارية؛ V2 gate يظل OFF والأسعار/الاشتراكات القائمة لا تتغير. Admin 3.0 يظل خلف بوابته.
## 8. الاستمرارية

- حدّث `HANDOFF.md` بعد كل خطوة منطقية، وكل ساعة على الأكتر، وقبل ما توقف.
- اعمل commit وpush على فرع الشغل.
- لو الـcontext أو الـlimit قرّب يخلص:
  1. وقّف أي مهمة كبيرة.
  2. احفظ الشغل الجزئي على الفرع (draft PR).
  3. حدّث `HANDOFF.md` والملف ده.
  4. اعمل push واتأكد من الـSHA.
  5. قول للمالك بالعربي إيه اللي اتعمل وإيه اللي لأ.
- لو الـpush فشل، قول بوضوح إن الشغل ما وصلش GitHub.
- الحالات: ينتظر التنفيذ · جزئي · منفذ غير مختبر · منفذ ومختبر · غير متحقق منه.
- **Approved ≠ Implemented ≠ Tested ≠ Merged ≠ Migrated ≠ Deployed ≠ Verified**
