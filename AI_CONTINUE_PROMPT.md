# إحلقلي — برومبت الاستكمال المباشر لأي AI

آخر تحديث: **2026-12-12 22:59 Africa/Cairo / 20:59 UTC**.

انسخ هذا الملف للوكيل التالي. هذه نقطة استكمال عمل قائم، وليست شهادة اكتمال. اقرأ أحدث نسخة من الفرع `docs/live-execution-handoff` ومن main وقارن التواريخ قبل أي تنفيذ.

## التكليف والصلاحيات

استكمل مشروع إحلقلي الموجود: راجع الكود والخطط والفروع، أصلح واختبر، وافتح PRs وادمج Squash بعد نجاح CI على نفس HEAD، ثم رحّل Staging أولًا وانشره واختبره، وبعد تحقق النسخ والاستعادة انشر Production. المالك فوّض الخطوات التقنية الروتينية صراحةً، وطلب البحث عن الإعدادات محليًا وإصلاح Railway وتنزيل كل ملفات المشروع على Desktop. لا تطلب موافقة جديدة على هذه الخطوات. لا تضف تكلفة، ولا تغيّر الأسعار أو السياسة التجارية، ولا تحذف بيانات/هويات حقيقية أو تعطل الاختبارات. لا تفعل Subscription V2 التجاري.

طلب المالك الأخير: ارفع ملف Markdown بخطوات التنفيذ وحدثه بعد كل عمل، لكي يكمل أي AI إذا انتهت حدود الاستخدام. حدّث هذا الملف وPROJECT_COMPLETION_HANDOFF.md وHANDOFF.md بعد كل مرحلة وقبل التوقف، ثم commit/push على فرع العمل، دون main مباشرة.

## أين المشروع الآن؟

- المستودع الصحيح: https://github.com/7amedgaming-dot/ehlaqly (انتقل من mediazone2025-web؛ أصل Git المحلي عُدّل).
- main: `a560f2864c933433f1797bea22cc2e5cc65dc282`، يتضمن إصلاح الصور #382.
- checkout التنفيذ: `E:\codx\2026-12-12\files-pasted-by-the-user-ehlaqly-2\work\ehlaqly`.
- نسخة Desktop الكاملة: `C:\Users\Mohamed\Desktop\Ehlaqly-Complete-2026-12-12`. تم clone كامل وجلب كل رؤوس PR إلى `refs/remotes/origin/pr/*`، مع الفروع والتاريخ. حدّثها بـfetch/pull دون الكتابة فوق تعديلات المستخدم.
- فرع التوثيق الحالي: `docs/live-execution-handoff`، من main المذكور.
- PR مفتوح آخر وقت الجرد: #369 `fix/door-qr-a4-poster`، HEAD `d1f0d33d45629dc876675209ea370614aec9798b`. CI قديم أخضر، لكنه يحتاج مراجعة diff ودمج أحدث main وإعادة CI قبل الدمج.
- #358–#365/#362/#363/#367 وأعمال الريفاكتور #370–#381 دُمجت بواسطة جلسات متعددة. لا تعِد تنفيذها. #356 مغلق على GitHub لكن اختبار دورة Google الحقيقية على Staging ما زال غير موثق كقبول كامل.

## ما أنجزته هذه الجلسة بأدلة

1. أثبتت أن فشل CI القديم كان Billing قبل أي خطوة. العائق انتهى بعد نقل المستودع في عمل متزامن. لا تطلب إصلاح Billing القديم مجددًا دون فشل جديد.
2. أصلحت تحرير ImageBitmap في `src/lib/shrink-photo.ts`، واختبرت النجاح وفشل canvas وفشل encoding. الاختبارات الثلاثة فشلت قبل الإصلاح ثم نجحت.
3. #382 دُمج Squash بعد نجاح CI `49024925658` (static + e2e + check) على `9bd1b04b7b8416edbc94e2ff8f37e8d5bf3ce68f`، الناتج main `a560f28`. الفرع المدموج حُذف بعد التحقق.
4. اختبارات محلية على c7544e1 + إصلاح الصور: **818/818، 87 ملفًا**، TypeScript ناجح، lint صفر أخطاء و151 تحذيرًا قائمًا، Next build ناجح، migration-order ناجح. اختلاف CRLF على Windows كان يفشل اختبارَي fingerprint؛ أُعيدت بايتات Git الأصلية، دون تعديل SQL أو manifest أو تخفيف الاختبارات. `core.autocrlf=false` محليًا.
5. عثرت على إعدادات سليمة في `D:\ehlaqly\.env.local` و`D:\ehlaqly-main\.env.local`. لا تعرض المحتوى. تحقق من هوية المشروع عند الاستخدام. جهزت `.env.local` متجاهلًا في checkout التنفيذ يحتوي **STAGING_DATABASE_URL فقط**. أضفت Secret بنفس الاسم إلى GitHub بأمان عبر stdin. اتصال الإنتاج موجود في المصدر المحلي ولم يُنسخ/يُستخدم للكتابة بعد.
6. شغلت `deleted-account-isolation-checks.sql` و`subscription-v2-paid-period-checks.sql` و`subscription-v2-quota-checks.sql` كلًا في BEGIN/ROLLBACK مستقل مع الترحيلات الستة؛ الثلاثة نجحت.
7. طبقت الترحيلات الستة التالية على Staging من main نظيف باستخدام runner المعتمد، ثم --check: **صفر pending**:
   - `20261212160109_deleted_account_isolation.sql`
   - `20261212160203_deleted_account_isolation.sql`
   - `20261212165252_deleted_account_isolation_helpers.sql`
   - `20261212175901_subscription_v2_paid_periods.sql`
   - `20261212175902_subscription_v2_quota_capacity.sql`
   - `20261212201337_desk_boot_and_batch_saves.sql`
8. تحقق كتالوج Staging: **221 ledger rows** (220 ملفات main + صف تاريخي قديم يجب إبقاؤه)، **15 live_account_guard policies**، desk_boot موجود، **V2=false**.
9. أصلحت مصدر Railway Staging من المستودع القديم إلى الجديد. لم تتضمن التغييرات المعلقة إلا source.repo واحدًا وغير مدمر. قبلتها ضمن تفويض النشر؛ deployment **207ca0e8-c222-4000-b084-05c8496f2964 SUCCESS** على **c7544e1**. GET /api/health أعاد {ok:true} و/login أعاد 200. هذا ليس إثبات جميع الرحلات.

## النسخ الاحتياطي والاستعادة — المهمة الجارية

- شغلت workflow النسخ المعتمد: https://github.com/7amedgaming-dot/ehlaqly/actions/runs/49024579829 — **SUCCESS**.
- artifact `ehlaqly-20261212-2049` نُزّل إلى `work/backup-49024579829`.
- checksum SHA256 مطابق، فك التشفير ناجح، pg_restore --list ناجح: **126 public tables، 11 subscription_v2 tables، 1159 ACL entries**.
- مفتاح فك التشفير الموجود مسبقًا: `D:\ehlaqly-backup-key\backup-private-key.pem`؛ لا تطبعه ولا ترفعه أو تنسخه للمستودع.
- dump المفكوك مؤقتًا: `E:\codx\2026-12-12\files-pasted-by-the-user-ehlaqly-2\work\backup-restore.dump`. يحتوي بيانات حساسة؛ لا ترفعه. TOC في `work/backup-toc.txt`.
- أدوات PostgreSQL 17.12 في `D:\tools\pgsql\bin` كانت ناقصة timezonesets وملفات extension. نُزّل مصدر PostgreSQL الرسمي 17.12 وتحققت SHA256، واستُعيدت ملفات timezone وplpgsql/pgcrypto/pg_trgm/uuid-ossp من المصدر، دون تغيير أي قاعدة قائمة.
- cluster اختبار جديد ومعزول داخل `work/restore-drill/data`، localhost فقط **127.0.0.1:55439**، مستخدم postgres وكلمة سر عشوائية في `work/restore-drill/password.txt` (لا تطبعها). initdb نجح، والسجل يؤكد server ready. استُخدم Start-Process Hidden. عملية pg_ctl التابعة قد تبقى منتظرة؛ افحص server.log/pg_isready قبل تكرار البدء.
- **لم تُجرَ الاستعادة إلى هذا cluster بعد.** أكمل restore وحصر الأخطاء ومقارنة الأعداد والقيود/ACL/functions قبل أي ادعاء restore ناجح. قد تحتاج أدوار Supabase/امتدادات البيئة؛ لا تتجاوز فشلًا أو تسمي تحقق الأرشيف restore كاملًا.
- لا تنفذ restore فوق الإنتاج أو Staging المشترك. لا تشغل cron/push/email في cluster الاستعادة. أوقف cluster بعد التجربة واحذف فقط الملفات المؤقتة الحساسة التي أنشأتها، بعد التحقق من المسارات، مع حفظ تقرير بلا بيانات شخصية.

## Railway وProduction

- المشروع: `4afe4bdb-5100-4f8d-9324-ebe0b4496929`.
- Staging environment `9477c6e9-a749-4ad2-9296-5c9f4ffbf3e9`، service `a194cb76-1bc5-4293-b7b1-05a256ccf48b`.
- Production environment `1eb550e8-cf3a-4ad2-bcf4-393274b74b4d`، service `de70e343-892d-459d-ba72-a8302ec748c3`.
- الإنتاج ما زال deployment `9e88b65e-a829-4bed-b767-02d004401f5b` على **09765e5**؛ **214 migrations** عند آخر تحقق. الستة المذكورة لم تُطبق عليه في هذه الجلسة. مصدره يحتاج فحص/تحديث إلى المستودع الجديد بعد بوابات النشر.
- روابط: https://ehlaqly.com وhttps://ehlaqly-staging-staging.up.railway.app.
- بعد قبول restore وStaging الوظيفي: checkout main محدث، CI ناجح على SHA نفسه، قراءة أسماء وtargets من ملف الإعدادات دون كشف قيم، ثم runner الإنتاج --check/apply/--check. راجع source/staged changes، انشر وتحقق SUCCESS والـSHA والرحلات. لا تعتبر بدء deployment نجاحًا.

## خطوات الاستكمال بالترتيب

1. اقرأ AGENTS.md وHANDOFF.md وPROJECT_COMPLETION_HANDOFF.md وهذا الملف من أحدث main وفرع التوثيق. `git fetch --all --prune` ثم status/log وPRs/CI والنشر والدفاتر. لا تلمس checkout آخر فيه عمل غير محفوظ.
2. أكمل restore drill المحلي المعزول المذكور أعلاه. احتفظ بالنتائج الصادقة والقيود. أصلح نقص بيئة الاختبار دون تعطيل الفحوصات.
3. اختبر Staging بعد تطبيق الترحيلات: SQL scripts في rollback منفصل لكل ملف، ACL/RLS والبوابة OFF، واجهات عامة، auth/booking/dashboard مع fixtures مصرح بها. لا ترسل رسائل لعملاء أو تغيّر مدفوعات حقيقية.
4. حدّث Staging إلى أحدث main الأخضر (يشمل #382)، ثم استكمل Production وفق البوابات. المستخدم فوض النشر بالفعل؛ لا تكرر طلب إذن روتيني.
5. راجع #369 بالكامل، merge أحدث main داخل فرعه دون rebase/force، اختبر ثم CI ثم squash إذا صالح. راجع بقية الفروع بدليل patch equivalence لا بمجرد وجودها.
6. استكمل بقية المعتمد: refactor typed results/live-schema generation وAuth settings/CSP decision، Smart Home B–F، V2 settlement/add-ons/branches/proration/rewards/grace/UI/admin مع gate OFF، Admin 3.0 والمتطلبات المالية غير المحسومة، mobile/RTL/LTR/light/dark/device QA.
7. حدّث هذا الملف والتسليم بعد كل milestone وارفع commit. استخدم docs branch/PR الحالي للتوثيق ولا تنشئ نسخًا متضاربة. افصل رقم إنجاز الكود عن قبول الإطلاق؛ لا توجد نسبة موثوقة لكل المشروع حتى الآن.

## أوامر التشغيل المعروفة

PowerShell: استخدم `npm.cmd` و`npx.cmd`. dependencies موجودة في checkout التنفيذ.

```text
npx.cmd tsc --noEmit -p .
npm.cmd run lint
npx.cmd vitest run
npm.cmd run build
node scripts/migration-order.cjs check origin/main
node scripts/db-migrate.cjs --check --staging
node scripts/db-migrate.cjs --staging
```

أمر الترحيل الأخير يعمل فقط من main المحدث وبإعدادات التجريبي الصحيحة؛ لا تستعمله من فرع التوثيق. سجلات التنفيذ غير السرية في work: staging-precheck.log، staging-apply.log، staging-postcheck.log، current-vitest.log، current-typecheck.log، current-lint.log، current-build.log.
