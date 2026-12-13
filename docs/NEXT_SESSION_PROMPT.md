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
   - `docs/BARBER_SMART_HOME_PLAN.md` — Package C في PR #388؛ راجع CI على أحدث SHA، ثم ادمج وطبّق الترحيل وانشر Staging ثم Production قبل بدء D.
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

## آخر نقطة مؤكدة — 2026-12-13 (بعد دمج Package C وبناء Package D)
- Main: `923c015` (بعد دمج `#388` Smart Home C و`#389` تثبيت `search_path`). آخر CI على `main` (`#49043877988`) أخضر، وUptime (`#49045559102`) أخضر.
- Smart Home A (`#364`) وB (`#384`) منشوران على Staging وProduction (`08feb838`).
- Smart Home C (`#388` + `#389`) مدموجة على `main` لكن ترحيليها (`20261212224957_barber_home_modules.sql` و`20261213000100_home_module_helper_search_path.sql`) لسه ما اتطبقوش على Staging/Production.
- Smart Home D على فرع `feat/smart-home-package-d`: تاريخ وموعد وعدّاد بتوقيت القاهرة، الحالة الفعلية والوصول والحلاق المعين، وإجراءات مصرح بها فقط حسب الحالة والصلاحية (`shop_arrived` / `shop_start_next` / `shop_call_simple` / `openBookingChat`) مع migration `20261213005200_barber_home_timeline.sql` واختبارات unit + PGlite + E2E.
- أحدث backup مشفر ناجح: workflow `#49024579829`. Restore drill موثق بتاريخ 2026-12-08 في `docs/ROLLBACK_PLAN.md`.
- Subscription V2 OFF؛ `#360` مدموج، والمرحلة `02b-2b-2` و`03–12` متبقية. Issue `#368` مؤجلة حتى جاهزية catalog/checkout والموافقة التجارية.
- Staging فقط: `account_deletions_due` يسجل `Invalid API key` من قبل `#384`؛ Production لا يظهر الخطأ. لا تطبع أو تكشف قيمة `SUPABASE_SERVICE_ROLE_KEY`.

بعدها افحص:
- `git status` و`git log origin/main`
- `gh pr list` وآخر SHA لطلب #388
- أحدث CI على نفس SHA بالضبط
- آخر deployment على Railway والـSHA بتاعه
- `node scripts/db-migrate.cjs --check` من `main` محدّث

وما تتجاهلش أي فرع أو PR مفتوح.

## 3. الحالة وقت كتابة الملف (اتأكد منها بنفسك)

- **Smart Home C:** PR #388 يحتوي تفضيلات ترتيب وإخفاء وحدات الرئيسية لكل شخص ولكل محل، «كل الأقسام» ثابتة، المفضلة اختصارات مصفاة حسب الصلاحيات، والوضع المبسط/الكامل عرض فقط. حفظ التفضيلات يحدّث حالة المحل الحالية حتى تفضل بعد التنقل.
- **التحقق:** CI #49041557001 نجح على الرأس السابق (825 Vitest و57 E2E وTypeScript وLint وAudit وBuild). run #49042035997 كشف محدد Playwright غير فريد وتم إصلاحه؛ تحقق من CI على أحدث SHA قبل الدمج.
- **قاعدة البيانات:** migration `20261212224957_barber_home_modules.sql` لسه ما اتطبقتش. طبّقها من `main` بعد الدمج، Staging أولًا، وتحقق من ledger وACL وRLS وSupabase advisors.
- **النشر:** C لم يصل إلى Railway بعد. انشر Staging بعد migration والاختبار، وبعد قبول Staging والنسخة الاحتياطية انشر Production وتحقق من الموقع الحي.
- **Smart Home A/B:** #364 و#384 مدموجان ومنشوران. لا تكرر تنفيذهما.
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

1. افحص أحدث CI لطلب #388 على أحدث SHA بالضبط. لو أخضر، ادمجه Squash واحذف فرع الشغل.
2. من `main` المحدّث، طبّق `20261212224957_barber_home_modules.sql` على Staging فقط أولًا. تحقق من migration ledger، وأن `shop_home_modules_set` متاح لـauthenticated فقط ومرفوض لـanon/public، ثم شغّل Supabase advisors.
3. انشر Staging من `main` واختبر: تسجيل الدخول، ترتيب وإخفاء الوحدات، المفضلة، التنقل بعيدًا والعودة، حدود Basic/Pro/Business/System Only، موبايل/كمبيوتر، RTL/LTR.
4. بعد قبول Staging والتحقق من أحدث backup، طبّق نفس migration على Production، انشر Production، واختبر `https://ehlaqly.com` و`/api/health`. سجّل SHA وأرقام deployments والـledger.
5. بعد نجاح المرحلتين، علّم Package C مكتملًا وابدأ Package D. أكمل E وF كل واحدة في PR مستقل.
6. بعد Smart Home C–F، استكمل Subscription V2 مع إبقاء gate OFF. لا تبدأ Issue #368 قبل جاهزية الكتالوج والـcheckout والموافقة التجارية. Admin 3.0 يظل بعد بوابته.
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
