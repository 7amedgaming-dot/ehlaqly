# Project completion handoff

Updated 2026-12-12, Africa/Cairo. Owner authorized full review, routine fixes, tested merges, staging then production deployment. Preserve data, commercial decisions and the four plans. Added costs and destructive operations still require owner approval.

## Verified initial report

- Current main is `09765e54e6711cee3fe6ed0e96e51071b996be6a`, merged #357.
- Railway production deployment `9e88b65e-a829-4bed-b767-02d004401f5b` and staging `96849b1d-4531-45f0-87b1-3693dd624f36` both report SUCCESS for that commit. Fresh GET /api/health returned {"ok":true} on both https://ehlaqly.com and https://ehlaqly-staging-staging.up.railway.app.
- Refactor register currently has 52 checked and 12 unchecked items, 81.25% documented progress. This is a checklist metric. Whole-project verified completion remains unmeasured until requirements are reconciled with code, tests and runtime evidence.
- Earlier handoffs are stale. #341, #340, #344–#355 and #357 have landed. Do not recreate their work. #346 includes generated database types, #347 startup improvements, #348 public first paint, #349 destructive-route tests, #352 OAuth callback safety. Remaining gaps are still listed in docs/refactor.md.

## Confirmed blocker

GitHub Actions cannot start jobs. Fresh API read of check run 150681606133 annotations returned:

> The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings

Issue #361 tracks this. This is a repository account/billing gate, preceding code execution. Owner must resolve billing or available allowance without an unauthorized cost increase. Continue independent local development and review. Keep required CI enabled and avoid merging unchecked heads.

## Open changes inspected

| PR | Branch | Inspected head | State |
| --- | --- | --- | --- |
| #358 | perf/lazy-shop-editor | 0aba9501c96f03ebff7c3d41c92aae1a846960a5 | Open, latest CI failed |
| #359 | feat/marketing-contact-guide | 0ac6e132354fbf02796d3085934a44d20e25274b | Open |
| #360 | feature/subscription-v2-paid-periods | 5aeebf6fb209183845be6505bea2893b3d6162e5 | Draft, Actions startup blocker |

Re-read remote heads before modifying or merging. Other contributors are active. The old local review/refactor-lint branch is obsolete against current main and contains earlier duplicate work.

## Release blockers and ordered work

1. P0 issue #356. Verify deleted-account isolation across RPC, RLS and server routes. Previous owner-authorized unban left deleted profiles and some provider identities. Review actual latest functions and add isolated regression tests. Preserve historical rows. Establish safe provider re-registration using synthetic staging users before production identity operations.
2. Resolve GitHub Actions billing gate with owner. Then rerun CI on exact current heads and merge compatible reviewed PRs sequentially.
3. Reconcile database migration ledgers, storage policies, Auth settings and security advisors in both environments. Earlier database reports are evidence to recheck. Never replay already applied SQL or modify historical migration files.
4. Complete refactor gaps. Knip cleanup, typed legacy RPC calls and actual schema regeneration check, desk boot batching, atomic catalog saves, shared realtime channel, large-screen decomposition and remaining security checks. Keep nonce CSP rendering implications explicit.
5. Complete approved subscription V2 work behind its disabled release switch. Preserve current four-plan commercial behavior. Verify private-schema backup and isolated restore before activation. Resolve commercial proposals with the owner before changing prices or release selection.
6. Review all master requirements, Admin 3.0, marketing, native signing, notifications, UI/UX, accessibility and real-device release checks. Paymob remains deferred. Preserve Montserrat Arabic Bold in both languages, optional service choice, Business queue exclusion and System Only customer invisibility.
7. Run required lint, TypeScript, database/unit tests, production build and isolated browser scenarios. Deploy staging, verify migrations and behavior, then production with health and smoke checks. Report actual measurements and residual risks.

## Exact next action

Read HANDOFF.md, AGENTS.md, docs/MASTER_REQUIREMENTS.md, docs/refactor.md and the current open PRs. Investigate issue #356 by locating every current definition of require_live_session, require_user and affected policies, plus requestUser and deletion routes. Create a fresh security branch from latest origin/main. Reproduce access expectations only in an isolated database test before implementing the fix.

The initial audit has checked current branch/PR/issue inventory, recent history, current deployment status and public health. Whole-repository code review, current database audit, full testing and release certification are still pending.

## Continuation protocol

Update this file with each verified milestone, failed test, blocker, branch/PR head, migration state and deployment ID. Push checkpoints before session end. Maintain HANDOFF.md and the affected plan registers. Never claim a checked box proves live release readiness.

Continue authorized independent work during infrastructure blockers. Request owner intervention only for the confirmed account/billing gate, costs, destructive operations or unresolved commercial decisions.

## تحديث التحقق المباشر

- سجل إحلقلي 2.0 يوثق 89 منفذًا ومختبرًا من 91 قرارًا ساريًا، نحو 98% ضمن هذا السجل، وقرارًا ملغيًا. ولا يزال قياس قبول جميع النطاقات والإطلاق مفتوحًا.
- مشروع Supabase التجريبي والإنتاجي ACTIVE_HEALTHY. قارنت أسماء الملفات الـ214 في main بسجل التطبيق public._migrations. الإنتاج مطابق بالكامل. التجريبي يشمل كل الملفات وإدخالًا تاريخيًا إضافيًا: 20261212000357_booking_reminders_chat_arrival.sql. حافظ على هذا الإدخال.
- فحص كتالوج القاعدة لم يجد جدولًا عامًا فعليًا بدون RLS. رصد Supabase advisory تحذيرات تشمل search_path المتغير ومنح SECURITY DEFINER وحماية كلمات المرور. يلزم التصنيف بحسب الوصول المتوقع دون افتراض أن كل تحذير يمثل ثغرة. [مرجع Supabase](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)
- سجل Railway المباشر أحدث من سجل GitHub Deployments هنا. محاولة بناء إنتاج أقدم لنفس 09765e5 فشلت، وإعادة النشر نجحت في البيئتين. فحص الصحة أعاد 200، ووقت الطلب الواحد 0.38 ثانية للإنتاج و0.34 ثانية للتجريبي. هذه قراءة لحظية وليست اختبار ضغط.
- أحدث تشغيل للنسخ الاحتياطي 48988462858 فشل. آخر نجاح ظاهر 48814366815. أعد التحقق من توافر الأثر وإمكان استعادته قبل ترحيلات الإنتاج. [سجل النسخ](https://github.com/mediazone2025-web/ehlaqly/actions/workflows/backup.yml)
- العمل المحلي للتسويق على feat/ehlaqly-marketing-orders عند 5ff64b2. احفظه كمرجع واعزل الإضافات قبل أي PR لأن #353 دمج أساسًا بديلًا و#359 يقترح مسار استفسارات مختلفًا.
- أولوية التنفيذ الحالية #356. أحدث require_live_session في 20261212000344_account_suspend.sql يرفض الجلسة المنتهية والتوقيف. فحص حالة سجل الحذف في هذا المسار جزء مستقل من المعالجة، مع استمرار التحقق من RLS المباشر وإعادة التسجيل.

