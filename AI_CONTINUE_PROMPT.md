# إحلقلي — برومبت الاستكمال المباشر لأي AI

آخر تحديث: **2026-12-12 23:28 Africa/Cairo / 21:28 UTC**.

انسخ هذا الملف للوكيل التالي. هذه نقطة استكمال عمل قائم، وليست شهادة اكتمال. اقرأ أحدث نسخة من الفرع `docs/live-execution-handoff` ومن main وقارن التواريخ قبل أي تنفيذ.

## التكليف والصلاحيات

استكمل مشروع إحلقلي الموجود: راجع الكود والخطط والفروع، أصلح واختبر، وافتح PRs وادمج Squash بعد نجاح CI على نفس HEAD، ثم رحّل Staging أولًا وانشره واختبره، وبعد تحقق النسخ والاستعادة انشر Production. المالك فوّض الخطوات التقنية الروتينية صراحةً. لا تطلب موافقة جديدة على هذه الخطوات. لا تضف تكلفة، ولا تغيّر الأسعار أو السياسة التجارية، ولا تحذف بيانات/هويات حقيقية أو تعطل الاختبارات. لا تفعل Subscription V2 التجاري.

## أين المشروع الآن؟

- المستودع الصحيح: https://github.com/7amedgaming-dot/ehlaqly
- main: `9b27fb50f00ff168c3667497743182f596255b9c` (يتضمن #382 و#383 و#369)، CI `49027875457` **SUCCESS**.
- checkout التنفيذ: `E:\codx\2026-12-12\files-pasted-by-the-user-ehlaqly-2\work\ehlaqly`.
- نسخة Desktop الكاملة: `C:\Users\Mohamed\Desktop\Ehlaqly-Complete-2026-12-12`، محدثة إلى `9b27fb5`.
- فرع التوثيق الحالي: `docs/live-execution-handoff`، مدمج فيه `origin/main` (`9b27fb5`).
- PRs المفتوحة: **صفر**. (#369 و#383 دُمجا Squash بعد نجاح CI).

## ما أنجزته هذه الجلسة بأدلة

1. **إكمال restore drill المحلي المعزول (`ehlaqly-20261212-2049`، run `49024579829`):**
   - أُصلح نقص `D:\tools\pgsql\share\timezone` بنسخ ملفات IANA zoneinfo المجمعة من Python `tzdata` (598 منطقة زمنية؛ `UTC` و`Africa/Cairo` يعملان).
   - نُفّذ `pg_restore` كاملًا إلى قاعدة `ehlaqly_restore` على cluster معزول `127.0.0.1:55439`: **`exit=0` خلال 4.2 ثانية بدون أي خطأ**.
   - تطابق الأعداد والصلاحيات: `public` **126 جدولًا / 799 دالة**، `subscription_v2` **11 جدولًا / 17 دالة**، `auth` **27 جدولًا (337 `auth.users`)**، `storage` **10 جداول**، `220` سجل `_migrations`، `15` سياسة `live_account_guard`، منح التنفيذ `183` لـ `anon` و`522` لـ `authenticated`.
   - أُوقف الـ cluster المعزول وحُذف `work/backup-restore.dump`.
2. **التحقق من Staging وتحديثه:**
   - `node scripts/db-migrate.cjs --check --staging`: **صفر pending** (كل الترحيلات الـ 220 مطبقة).
   - نجحت اختبارات SQL الثلاثة (`deleted-account-isolation-checks.sql`، `subscription-v2-paid-period-checks.sql`، `subscription-v2-quota-checks.sql`) في معاملات `BEGIN/ROLLBACK` مستقلة (`exit=0` لكل منها).
   - نُشر Staging تلقائيًا على `9b27fb5` (`1deb50db-c139-465b-b1cd-b680ff7fbba6` **SUCCESS**). فحص `/api/health`، `/`، `/login`، `/barber`، `/about` أعاد **200**.
3. **Production:**
   - `node scripts/db-migrate.cjs --check`: **صفر pending** (كل الترحيلات الـ 220 مطبقة بالفعل على Production).
   - حُدّث مصدر خدمة Production على Railway (`de70e343-892d-459d-ba72-a8302ec748c3`) من `mediazone2025-web/ehlaqly` إلى `7amedgaming-dot/ehlaqly` بدون تغييرات معلقة غير مرتبطة.
   - نُشر `a560f28` (#382) بنجاح (`5e581b83-4760-4c79-9be8-4215ea57d1a1` **SUCCESS**)، وفحص `https://ehlaqly.com` على `/api/health`، `/`، `/login`، `/barber`، `/about` أعاد **200**.
   - أُطلق نشر `9b27fb5` (#369) على Production بعد نجاح CI `49027875457` (راجع حالته النهائية في سجل الجلسة/Railway).
4. **اختبارات محلية على `main` (`9b27fb5`):**
   - `migration-order`: OK.
   - `tsc --noEmit`: `exit=0`.
   - `vitest run`: **87/87 ملفًا، 820/820 اختبارًا ناجحًا**.
   - `npm run lint`: `exit=0` (0 أخطاء، 151 تحذيرًا).
   - `npm run build`: `exit=0`.

## خطوات الاستكمال بالترتيب

1. تحقق من انتهاء نشر Production على `9b27fb5` وفحص `https://ehlaqly.com/api/health`، وإكمال التحقق الحي لدورة Google OAuth / إعادة التسجيل بحسابات اختبارية مصطنعة على Staging قبل إغلاق #356 نهائيًا.
2. استكمل بقية النطاق المعتمد بـ PRs متتابعة (واحد لكل جزء، من `origin/main` محدث، مع CI أخضر وSquash merge):
   - **Refactor المتبقي** (`docs/refactor.md`): part 6 (مراجعة Auth rate limits في Supabase dashboard + قرار nonce CSP)، part 9 (`desk_boot` وbatch saves، مراجعة قياسات)، part 10 (`DeskProvider` وتبويبات «المحل» / «المزيد» وتدفق حجز `LiveShop`).
   - **Barber Smart Home Packages B–F** (`docs/BARBER_SMART_HOME_PLAN.md`).
   - **Subscription V2 المتبقي** مع إبقاء البوابة **OFF** (`docs/SUBSCRIPTION_V2_PLAN.md`): grace / rewards / scheduled changes / branches / proration / add-on settlement / UI / admin.
   - **Admin Dashboard 3.0** (`docs/ADMIN_3_MASTER_PLAN.md`, A3.1–A3.11) بعد حسم المتطلبات المالية مع المالك.
   - **QA النهائي**: mobile / RTL / LTR / light / dark / real-device QA.
3. حدّث هذا الملف و`HANDOFF.md` و`PROJECT_COMPLETION_HANDOFF.md` بعد كل milestone وارفع commit على `docs/live-execution-handoff`.
