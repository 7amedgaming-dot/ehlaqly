# إحلقلي 2.0 | برومبت استكمال خطة الريفاكتور

آخر تحديث 13 ديسمبر 2026 بتوقيت القاهرة. الملف بيتحدّث مع كل تغيير في حالة التنفيذ أو ظهور عائق. الأرقام هنا تخص الأجزاء العشرة في [خطة الريفاكتور](./refactor.md).

## انسخ البرومبت ده لأي AI هيكمّل

```text
كمّل تنفيذ الأجزاء العشرة في docs/refactor.md لمستودع 7amedgaming-dot/ehlaqly.
ابدأ من نقطة الاستئناف في docs/REFACTOR_HANDOFF.md واقرأ AGENTS.md وHANDOFF.md.
راجع GitHub وRailway ودفتر الترحيلات قبل أي خطوة. اعتمد آخر حالة موثقة من الأدوات.
كمّل جزء واحد في كل مرة، واشتغل في فرع مستقل من main. لو اشتغل حد بالتوازي
ادمج أحدث origin/main في فرع العمل. ممنوع الدفع مباشرة إلى main أو إعادة كتابة التاريخ.
شغّل الاختبارات اللي بتغطي التغيير، وانتظر CI ناجح على نفس الـcommit، ثم ادمج Squash
وفق الصلاحيات الممنوحة. نفّذ الترحيلات من main المحدث، والتجريبي قبل الإنتاج.
للجزء 6 تحديدًا، تحقق من نشر التطبيق في كل بيئة قبل تطبيق SQL الخاص به فيها.
افحص النسخة المنشورة في كل بيئة وسجّل رقم PR والـcommit وروابط CI والنشر وحالة الترحيل.
حدّث docs/refactor.md وHANDOFF.md والملف ده مع كل خطوة مؤكدة أو عائق.
اقف عند أي فشل ترحيل أو نشر، شخصه من الأدلة، واعمل إصلاح قابل للمراجعة قبل المتابعة.
حافظ على خط Montserrat Arabic Bold بالعربي والإنجليزي، والباقات الأربع وأسعارها
وصلاحياتها والبيانات الحالية. اختيار الخدمة اختياري. الدور يظل في Pro وBusiness وفق القرار المعتمد المسجل في NEXT_SESSION_PROMPT.md، ولا ظهور
System Only للعملاء، ولا حلاق في البيت أو استهلاك مستلزمات أو QR للتذكرة. Paymob مؤجل.
الموافقتان المسجلتان للجزء 6 هما أكواد الهواتف المصرية +20 فقط، وكلمات السر الجديدة
8 أحرف على الأقل. كلمات السر القديمة تظل صالحة لتسجيل الدخول.
تأكد من النسخة الاحتياطية قبل تغييرات البيانات الحساسة. استخدم بيانات وموفّرات وهميين
في الاختبارات الحساسة، وفحوص قراءة فقط على البيئة الحية. ما تطبعش أسرار أو بيانات عملاء.
```

## الحالة المؤكدة

**الريفاكتور اتقفل كخطة كود بعد الأجزاء 1–10؛** آخر المتابعات #370–#377 و#383 مدموجة، وmain الحالي `08feb838` منشور على Staging وProduction. المتبقي بندان غير متعلقين بتغيير كود عادي: مراجعة Supabase Auth rate limits من لوحة المشروع، وقرار CSP nonce المؤجل عمدًا لتجنب تحويل الصفحات الثابتة إلى ديناميكية.

| الجزء | الحالة | الدليل |
| --- | --- | --- |
| 1. صلاحيات دوال قاعدة البيانات | مدموج ومنشور. اتطبق SQL على التجريبي والإنتاج. إعداد الدور المُدار `supabase_admin` عند المزود. | [#333](https://github.com/7amedgaming-dot/ehlaqly/pull/333) · `20261212005745_close_function_grants.sql` |
| 2. التذكيرات والعمليات المتزامنة | مدموج ومنشور. الترحيل والجدولة اتراجعوا على البيئتين. | [#334](https://github.com/7amedgaming-dot/ehlaqly/pull/334) · `20261212010408_reminders_and_races.sql` |
| 3. الفهارس وسياسات القراءة | مدموج ومنشور. اتم فحص الفهارس وسياسات RLS على البيئتين. خطط البحث استخدمت الفهارس في اختبار التجريبي. | [#335](https://github.com/7amedgaming-dot/ehlaqly/pull/335) · `20261212010928_indexes_and_rls_speed.sql` |
| 4. إعادة محاولة إرسال الإشعارات | مدموج ومنشور. اتطبق SQL، ورجع المسار 401 للطلب من غير اعتماد على البيئتين. | [#336](https://github.com/7amedgaming-dot/ehlaqly/pull/336) · [CI](https://github.com/7amedgaming-dot/ehlaqly/actions/runs/48962515710) |
| 5. معالجة الأخطاء والمبيعات الأوفلاين | مدموج ومنشور على البيئتين. اختبار رجوع الاتصال نجح، وفحص صحة الإنتاج نجح. | [#337](https://github.com/7amedgaming-dot/ehlaqly/pull/337) · [CI](https://github.com/7amedgaming-dot/ehlaqly/actions/runs/48963446685) · `541d8d9` |
| 6. أكواد التحقق وتسجيل الدخول | مدموج ومنشور؛ SQL متحقق في البيئتين، و3 اختبارات سلوك على التجريبي نجحت دون بيانات متبقية. فحص IP وحدود Auth وقرار CSP متبقية. | [#339](https://github.com/7amedgaming-dot/ehlaqly/pull/339) · [#342](https://github.com/7amedgaming-dot/ehlaqly/pull/342) · [checkpoint](REFACTOR_RESUME_CHECKPOINT.md) |
| 7. قواعد lint والأنواع | مكتمل. #341 مدموج (`a6f7e35`)، وتنظيف الـ exports الميتة مدموج في [#370](https://github.com/7amedgaming-dot/ehlaqly/pull/370) (`8900dcd`): 85 export، 79 اتشال منها `export` و6 اتمسحوا. مفيش ترحيل. | [#341](https://github.com/7amedgaming-dot/ehlaqly/pull/341) · [#370](https://github.com/7amedgaming-dot/ehlaqly/pull/370) |
| 8. الـproviders وأنواع Supabase | جزئي. الـproviders مدموجين (#344). الـ snapshot المتولّد و`callRpc` مدموجين (#346). [#375](https://github.com/7amedgaming-dot/ehlaqly/pull/375): `call()` بقى ياخد اسم دالة من الـ schema بس (`RpcName`)، و`rpc-args.test.ts` بيتأكد من أسماء الـ arguments في كل استدعاء. فاضل: أنواع النتيجة لكل استدعاء، وخطوة CI بتولّد الأنواع من داتابيز وتقارن. | [#344](https://github.com/7amedgaming-dot/ehlaqly/pull/344) · [#346](https://github.com/7amedgaming-dot/ehlaqly/pull/346) · [#375](https://github.com/7amedgaming-dot/ehlaqly/pull/375) |
| 9. حجم الحزم والتحميل والطلبات | جزئي. مدموج: قاموس الإنجليزي عند الطلب وتابات المكتب lazy (#345)، بداية المكتب (#347)، العرض الأول للصفحات العامة (#348)، `ShopEditor` lazy (#358)، صفحة المحل من السيرفر (#328)، وقناة realtime واحدة لكل حاجة متراقبة [#371](https://github.com/7amedgaming-dot/ehlaqly/pull/371) (`f787561`). فاضل: `desk_boot` والحفظ الدفعي، والاتنين محتاجين ترحيلات SQL. | [#371](https://github.com/7amedgaming-dot/ehlaqly/pull/371) |
| 10. تقسيم الشاشات واختبار المسارات | جزئي. اختبارات المسارات (#349). مكتب الحلاق اتقسم [#372](https://github.com/7amedgaming-dot/ehlaqly/pull/372) (`673a32e`): الصفحة 118 سطر، والباقي في `src/components/barber/desk/`. `Accounts` و`AdminDashboard` اتقسموا [#373](https://github.com/7amedgaming-dot/ehlaqly/pull/373) (`90ddf24`). أجزاء صفحة المحل الثابتة [#374](https://github.com/7amedgaming-dot/ehlaqly/pull/374). فاضل: `DeskProvider`، وتابات «المحل» و«المزيد» كـ components، وتقسيم الحجز في `LiveShop`، ونقل طلبات البيانات لـ hooks. | [#372](https://github.com/7amedgaming-dot/ehlaqly/pull/372) · [#373](https://github.com/7amedgaming-dot/ehlaqly/pull/373) · [#374](https://github.com/7amedgaming-dot/ehlaqly/pull/374) |

آخر نسخة احتياطية مؤكدة في المراجعة دي هي [تشغيل GitHub المشفّر](https://github.com/7amedgaming-dot/ehlaqly/actions/runs/48814366815). افحص أحدث نسخة ناجحة قبل أي تغيير جديد على الإنتاج.

## نقطة الاستئناف

> 2026-12-12 night — **Refactor closed.** All ten parts are done on main except two items that are not code: Supabase Auth rate limits (part 6) need someone with access to project gpqklmywdycqwcrxexgv to review them in the dashboard (this account gets «You do not have access»), and the nonce CSP (part 6) is deferred on purpose: Next.js puts a nonce only on per-request pages, so every static page would turn dynamic (slower, costlier); the current CSP keeps frame-ancestors, base-uri, object-src and form-action closed. Revisit if the site ever shows user-written HTML. Last PRs: #377 desk_boot + batch service saves (migration 20261212201337, applied to production), #378 desk shop tab and account menu, #379 team / expenses hooks, #380 e2e as its own CI job (CI ~5 → ~3 min, required check still named check), #381 services and booking data out of Catalog / LiveShop, #383 call() results from the schema + CI test that database.types.ts matches the migrations. Production on Railway runs main 9b27fb5 (#369, includes all of the above), /api/health 200; the Railway GitHub link works again.

> 2026-12-12 — Refactor part 9 `perf/lazy-shop-editor`: extract photo resizing and unsaved guard into small shared modules, remove all four eager photo consumers' imports from ShopEditor, lazy-load editor and keep setup tile navigation waiting for the actual DOM section. Existing setup-guide browser test extended to open photos. No SQL, pricing or permission changes. Fresh full CI and build-size measurement pending. #349 and #352–355 merged; both Railway environments verified SUCCESS at 0493f77. Issue #356 (deleted-profile isolation/re-registration) remains P0.

> 2026-12-12 — #348 merged as c3c6c73 after full green CI 48978750176 (including no-JS public first paint and protected boot gate); first-paint item complete at code/CI level. #347 startup already merged. Refactor 10 small test-only follow-up covers the two remaining destructive admin API handlers with 17 fully mocked cases: authentication, rate limit, invalid target, caller-scoped RPC refusal, database/network error, no privileged cleanup before success, partial deletion and retry. Existing account/signin/reset/shop-photo route tests already present. No handler changes, no actual deletion, no database changes. Fresh CI required; remaining part 9 batching/server-side shop data/realtime, part 6 live security checks, part 7 Knip, part 8 RPC migration and parts of 10 still open. Deployment of latest main not yet verified.

> 2026-12-12 — #347 merged as ff39fcf after full green CI 48978029730; startup improvement complete at code/CI level. #346 merged 3a5a1db; staging deployed that SHA successfully (b68154a2), production last verified ce02e0e, newer deploy pending at check. Refactor 9 next candidate: root/login/about SSR before local session restore, audited explicit public allowlist, protected routes keep boot gate, login uses actual provider signIn callback before restoration, intro reads storage only after mount. Added unit and no-JS browser coverage; fresh CI needed. Storage catalog checked in both environments: booking-chat private, shop-photos public by design, 2 MB JPEG/PNG/WebP, RLS on storage.objects with no direct policies; privileged server routes check caller via RPC/ownership. No live upload or signup test; no database changes. Remaining part 6, 7, 8, 9, 10 items unchanged except merged startup.

> 2026-12-12 — #346 merged as 3a5a1db after all CI steps passed (48977471848). Generated Supabase public types and migration fingerprint guard are in main; remaining typed call-site migration and live regeneration comparison remain open. Refactor 9 startup follow-up from main: single getSession UI hint instead of getSession+getUser, parallel onboarding RPCs only if no shops, explicit retry rather than registration/permission bypass on read errors. Existing shop state retained on refresh failure. Five targeted unit tests added; fresh CI required. No SQL changes. #340 previously merged, native/release validation still separate. Knip, part 6 follow-ups, remaining refactor 9 and 10 remain open.

> 2026-12-12 — #340 merged after two successful current-head CI runs (48976755271, 48976738170), squash ce02e0e. Refactor part 8 follow-up: generated public schema types via the authorized Supabase connector; production/staging matched byte-for-byte except PostgrestVersion. Snapshot tied to all 209 migration blob IDs, with Vitest guard for changed files/snapshot. Browser client instantiated with Database; legacy sb() and call<T> compatibility retained, new typed callRpc used for ensure_profile and accept_terms. Fresh CI required. Full RPC migration and actual regeneration comparison in CI remain; fingerprint guard is not a live schema comparison. No database writes or new migration.

> PR 7 integration candidate prepared; verify the current SHA and run fresh CI, lint and Knip. 2026-12-12 — PR 7 integration candidate: reconciled original single-commit lint/type-safety delta from e082cd4 against current main 891370f using exact original blob identity for unchanged base files and contextual edits for changed files. Kept new OTP/mail/db-down code and existing pgHint/offline sale semantics; added two error classification regression tests. No migration or production change. Merge commit retains both parent histories. Knip cleanup, fresh CI and all required tests are still pending; do not mark part 7 done or merge until verified. Part 6 follow-up IP/Auth/CSP/advisor review remains open; do not repeat applied SQL.

1. لا تعِد تطبيق ترحيلات الجزء 6؛ تم التحقق من SQL على التجريبي والإنتاج. راجع الدليل في [checkpoint](REFACTOR_RESUME_CHECKPOINT.md).
2. راجع IP الحي وحدود Auth وقرار CSP، وسوّ سجل الترحيل التاريخي الزائد في staging دون حذف أو تعديل غير مدروس. راجع تنبيهات الأمان بصورة منفصلة.
3. الجزء 7: نظّف exports الميتة اللي Knip بيطلعها (بعد ما تتأكد إن الاختبارات مش بتستخدمها)، في PR صغير.
4. الجزء 8: ادمج PR الـproviders بعد CI. بعده ولّد أنواع قاعدة البيانات (`supabase gen types typescript` → `src/lib/database.types.ts`)، `createClient<Database>`، اربط `call()` بأسماء ومعاملات RPC، وضيف خطوة CI بتفشل لو الملف قديم. محتاج Supabase CLI ورابط داتابيز أو Docker.
5. نفّذ الجزء 9 بعده. قس الأثر قبل وبعد، وغطِّ تحميل قاموس الإنجليزي عند الطلب، العرض الأول للصفحات العامة، تجميع تحميل مكتب الحلاق، والحفظ الدفعي وسياسات polling المذكورة في الخطة. شغل اختبارات الحجز والفواتير والباقات بالبيانات المعزولة.
6. نفّذ الجزء 10 بعده. قسّم مكتب الحلاق والشاشات الكبيرة، انقل طلبات البيانات إلى hooks، وغطِّ مسارات API المطلوبة. شغّل نفس سيناريوهات المتصفح وقارنها بالأساس.

## تسجيل التقدم

بعد كل خطوة، سجّل التاريخ ورقم PR والـcommit وحالة الاختبارات، ثم حالة نشر كل بيئة وترحيلها بالدليل. حدّث سطر الجزء في الجدول ونقطة الاستئناف، وارفع التحديث في نفس PR الجاري. سجل أي بند ناقص باسم محدد، وخلي حالة «مدموج» و«منشور» و«مرحّل ومتحقق» واضحة.


## Latest verification — 2026-12-13

- Refactor code follow-ups #370–#377 and #383 are merged; PR #385/#386 closed the booking extraction and documentation handoff. Current main `08feb838` is deployed to both environments.
- `docs/refactor.md` has 62/64 checklist items checked. The remaining two are: Auth rate limits requiring dashboard access, and nonce CSP deferred by owner due static-page/performance implications. Do not reopen completed refactor parts.
