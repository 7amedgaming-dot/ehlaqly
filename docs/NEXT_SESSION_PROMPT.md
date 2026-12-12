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
   - `docs/BARBER_SMART_HOME_PLAN.md` — الشغل التالي Package C بعد اكتمال A وB.
   - `docs/refactor.md` و`docs/REFACTOR_HANDOFF.md` — الريفاكتور اتقفل على مستوى الكود؛ المتبقي فحص Auth rate limits وقرار CSP المؤجل.
4. بعد Smart Home C–F: استكمل Subscription V2 من `docs/SUBSCRIPTION_V2_HANDOFF.md` (مع إبقاء gate OFF)، ثم Admin Dashboard 3.0 من `docs/ADMIN_3_MASTER_PLAN.md` (A3.1–A3.11).
5. السجلات:
   - `plan.md`
   - `docs/MASTER_REQUIREMENTS.md`
   - `docs/REMAINING_EXECUTION_PLAN.md`
   - `docs/IMPLEMENTATION_STATUS.md`
   - `docs/PROGRESS_TRACKER.md`
   - `docs/IMPLEMENTATION_PLAN.md` (فيه التعارضات D-01–D-04)
6. `README.md` و`README.ar.md` و`.env.example` (أسماء المتغيرات بس) و`docs/railway.md`.

## آخر نقطة مؤكدة — 2026-12-13
- Main: `08feb838af39c08da37770229023a2baf90b5d17` (#384 merged).
- PR CI #49034415509 وmain CI #49034867631 نجحا؛ 821 Vitest و56 Playwright E2E.
- Railway Staging `fe37caff-a626-4b27-a516-3c6a48653578` وProduction `171921a3-6f9d-4a73-874e-d7e772fc15e5` SUCCESS على نفس SHA.
- Subscription V2 ما زال OFF، والأسعار لم تتغير.
- Staging فقط: `account_deletions_due` يسجل `Invalid API key` منذ ما قبل #384؛ Production لا يظهر نفس الخطأ. افحص إعداد `SUPABASE_SERVICE_ROLE_KEY` دون طباعة قيمته.

بعدها افحص:
- `git status`
- `git log origin/main`
- `gh pr list`
- آخر CI
- آخر deployment على Railway والـSHA بتاعه
- `node scripts/db-migrate.cjs --check` من `main` محدّث

وما تتجاهلش أي فرع أو PR مفتوح.

## 3. الحالة وقت كتابة الملف (اتأكد منها بنفسك)

- 2026-12-12 — #348 merged as c3c6c73 after full green CI 48978750176 (including no-JS public first paint and protected boot gate); first-paint item complete at code/CI level. #347 startup already merged. Refactor 10 small test-only follow-up covers the two remaining destructive admin API handlers with 17 fully mocked cases: authentication, rate limit, invalid target, caller-scoped RPC refusal, database/network error, no privileged cleanup before success, partial deletion and retry. Existing account/signin/reset/shop-photo route tests already present. No handler changes, no actual deletion, no database changes. Fresh CI required; remaining part 9 batching/server-side shop data/realtime, part 6 live security checks, part 7 Knip, part 8 RPC migration and parts of 10 still open. Deployment of latest main not yet verified.

- 2026-12-12 — #347 merged as ff39fcf after full green CI 48978029730; startup improvement complete at code/CI level. #346 merged 3a5a1db; staging deployed that SHA successfully (b68154a2), production last verified ce02e0e, newer deploy pending at check. Refactor 9 next candidate: root/login/about SSR before local session restore, audited explicit public allowlist, protected routes keep boot gate, login uses actual provider signIn callback before restoration, intro reads storage only after mount. Added unit and no-JS browser coverage; fresh CI needed. Storage catalog checked in both environments: booking-chat private, shop-photos public by design, 2 MB JPEG/PNG/WebP, RLS on storage.objects with no direct policies; privileged server routes check caller via RPC/ownership. No live upload or signup test; no database changes. Remaining part 6, 7, 8, 9, 10 items unchanged except merged startup.

- 2026-12-12 — #346 merged as 3a5a1db after all CI steps passed (48977471848). Generated Supabase public types and migration fingerprint guard are in main; remaining typed call-site migration and live regeneration comparison remain open. Refactor 9 startup follow-up from main: single getSession UI hint instead of getSession+getUser, parallel onboarding RPCs only if no shops, explicit retry rather than registration/permission bypass on read errors. Existing shop state retained on refresh failure. Five targeted unit tests added; fresh CI required. No SQL changes. #340 previously merged, native/release validation still separate. Knip, part 6 follow-ups, remaining refactor 9 and 10 remain open.

- 2026-12-12 — #340 merged after two successful current-head CI runs (48976755271, 48976738170), squash ce02e0e. Refactor part 8 follow-up: generated public schema types via the authorized Supabase connector; production/staging matched byte-for-byte except PostgrestVersion. Snapshot tied to all 209 migration blob IDs, with Vitest guard for changed files/snapshot. Browser client instantiated with Database; legacy sb() and call<T> compatibility retained, new typed callRpc used for ensure_profile and accept_terms. Fresh CI required. Full RPC migration and actual regeneration comparison in CI remain; fingerprint guard is not a live schema comparison. No database writes or new migration.

- 2026-12-12 — PR 7 integration candidate: reconciled original single-commit lint/type-safety delta from e082cd4 against current main 891370f using exact original blob identity for unchanged base files and contextual edits for changed files. Kept new OTP/mail/db-down code and existing pgHint/offline sale semantics; added two error classification regression tests. No migration or production change. Merge commit retains both parent histories. Knip cleanup, fresh CI and all required tests are still pending; do not mark part 7 done or merge until verified. Part 6 follow-up IP/Auth/CSP/advisor review remains open; do not repeat applied SQL.

- `main` عند `891370f` (#343) وقت التحقق؛ التطبيق المنشور `c529bb6`.
- **الريفاكتور:**
  - الأجزاء 1–5 مدموجة ومنشورة ومتحقق منها.
  - الجزء 6 (#339) مدموج، وإصلاح trigger `block_alias_signup` (#342) مدموج. SQL الإنتاج والتجريبي اتطبق واتحقق منه؛ اختبار التجريبي نجح في 3 حالات. راجع `docs/REFACTOR_RESUME_CHECKPOINT.md` على فرع `chore/lint-types`. لسه IP الحي وحدود Auth وقرار CSP متبقّيين.
  - الجزء 7 = PR #341 مفتوح.
  - الأجزاء 8–10 متبقية.
  - التفاصيل ونقطة الاستئناف في `docs/REFACTOR_HANDOFF.md`.
- **فروع كان عليها شغل يوم 2026-12-12:** `feat/offline-nearby-reopen` و`feat/ehlaqly-unified-account`. افحصهم قبل ما تلمس نفس الملفات.
- **Admin 3.0:** متسجل بس. بيبدأ بعد بوابة البدء اللي في ملفه.
- **PR التوثيق ده:** [#343](https://github.com/mediazone2025-web/ehlaqly/pull/343) على فرع `docs/admin-3-register`. فيه كمان #341 (ريفاكتور 7) و#340 draft (MD-02) مفتوحين.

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

1. لا تكرر Package A (#364) أو Package B (#384)؛ راجع أدلة الدمج والنشر في HANDOFF.md.
2. ابدأ Smart Home Package C من `docs/BARBER_SMART_HOME_PLAN.md`، جزء واحد في كل PR، مع الحفاظ على صلاحيات كل خطة ودور.
   - SQL الجزء 6 اتقفل. لا تعيد الترحيلات؛ تحقق من الأدلة والفحوص الباقية في `docs/REFACTOR_RESUME_CHECKPOINT.md` على فرع `chore/lint-types`.
   - بعده #341.
   - بعده الأجزاء 8، 9، 10.
3. بعد Smart Home، راجع إغلاق الريفاكتور وابدأ Admin 3.0 بـA3.1 (جدول تحقق من الإصلاحات الحرجة بالأدلة)، وبعده A3.3 (Shop ID من 1000).
4. اسأل المالك الأسئلة المفتوحة اللي في `docs/ADMIN_3_MASTER_PLAN.md`.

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
