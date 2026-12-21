**Production deployment verification — 2026-12-15:** Railway reports deployment `eab79201-eb8d-4561-accf-40bf9e4413ed` SUCCESS, runtime `05f21c41043e214afd8a52634c2c6191bb2d33b7`, one running replica, zero crashed replicas, zero service issues/failures and no pending deploy work. Direct public home/health requests were unavailable to this review's web tool; do not claim external HTTP or authenticated checkout acceptance. Provider re-registration (#356) and V2 readiness (#368) remain open.

**Production checkpoint — 2026-12-15:** post-merge main CI `49411527288` passed on `05f21c4`. Fresh encrypted Production backup rerun `49333327683`, job `152088771695`, succeeded; artifact `16819061648` exists and is not expired. Applied the two pending production migrations in canonical order (`20261214212419_platform_ledger_posting.sql`, then `20261214214732_admin_stats_date_ranges.sql`) with atomic ledger recording and validation. Production has all 237 canonical migrations; no missing or extra rows. Staging has all 237 plus its preserved historical row `20261212000357_booking_reminders_chat_arrival.sql`. Verified 3 posting triggers, zero unbalanced journal entries, both admin_stats overloads present and anon execute denied. V2 remains OFF in both environments (zero offers/paid periods). Production Railway deployment `eab79201-eb8d-4561-accf-40bf9e4413ed` for runtime `05f21c4` triggered; last observed BUILDING while old runtime `bc67c06` remained SUCCESS. Verify deployment and health before calling the release complete; authenticated checkout and real provider OAuth acceptance remain pending.

**Verified checkpoint — 2026-12-15 Cairo:** #468 merged as `05f21c4` after exact-head CI `49407912979` and WebKit `49407913021` succeeded. Staging Railway deployment `6fdf80b8-cfb3-4620-b563-2fe0a4869789` SUCCESS on this runtime. Staging A3.9 range RPC checks passed with synthetic admin claims (today/7/90 days, invalid range, legacy overload); not a real browser login. Staging had skipped the earlier `20261214212419_platform_ledger_posting.sql` before applying the independent date-range migration. Reconciled this one staging-only gap after proving independence and successful rollback-only backfill/count/balance/total assertions; applied original ledger SQL and recorded it atomically, then confirmed 3 posting triggers, 1 balanced historical staging entry and recorded migration. No production changes. #356: rollback-only synthetic Staging account tests passed for retired profile/token isolation, rejected direct write and RPC, active account access and stale nonexistent session; zero test users/tokens left. Real provider retirement/re-registration remains unverified. #368 deferred until V2 readiness/approval. Production app still `bc67c06` at this checkpoint; both ledger and date-range migrations pending. Fresh backup rerun `49333327683` and main CI `49411527288` pending at checkpoint. Recheck them before production migration in canonical order, deploy and verify live. No full-launch certification.

# Current review checkpoint — 2026-12-14

Reviewed canonical main 2637cda and open PRs #460/#468 plus issues #356/#368. #432 merged as 50ad21a. Fresh Railway read: staging 2637cda SUCCESS; production bc67c06 SUCCESS. No claim that later changes are on production.

PR #460 integration: merged main locally, preserved both sets of documentation/translations, updated schema manifest, renamed unapplied migration to 20261214214732_admin_stats_date_ranges.sql so it sorts after current main. Focused provenance/calendar tests 4/4 passed; migration order passed. Full Vitest suite passed: 90 files / 860 tests. Typecheck passed after regenerating stale Next route types with next typegen. Production build and updated-head GitHub CI remain in progress. Do not merge or deploy until exact updated head CI passes and staging/backup/migration gates are verified.

Next: inspect completion-vitest.log and completion-build.log in the parent work directory; finish PR #460 checks and review, push its branch, then verify exact-head CI before merge. Review #468 checkout behavior and add appropriate acceptance coverage. Keep #356 open until real provider retirement/re-registration is verified; keep #368 open until full new-plan readiness and all UX acceptance criteria pass. Overall completion percentage remains unverified; historical register counts are not launch readiness.

---

# Commercial execution checkpoint

Updated 2026-12-14, Africa/Cairo. Current branch feat/commercial-pricing-marketing started from main 476df2f.

Owner approved new subscription terms in docs/EHLAQLY_COMMERCIAL_RULES.md and directed marketing order completion through WhatsApp. This branch implements bilingual package and campaign completion links with price and duration, and records both decisions. Existing saved enquiries remain optional. No database migration or paid activation is part of this first change.

Validation so far: marketing-catalog and marketing-request tests, 11 passed. Full CI, merge and staging/production rollout remain pending. Inspect current PR head and remote main before each step.

Next: finish current UI checks and rollout. Then resume Subscription V2 lifecycle from current main, verify all migrations and release gate state, implement approved new-subscription terms while preserving paid and pending terms. Review grace/rewards, branches, proration, atomic quota and cutover before activation. Tax/verification duration proposals remain unresolved. Marketing payments are coordinated over WhatsApp with separate records.

Older local security/deleted-profile-session commit a2d87d4 is an unfinished pre-December-14 investigation. Do not apply its migration or merge stale duplicate security work.

---

# Project completion handoff

## Live release checkpoint — 2026-12-13 14:40 Africa/Cairo

- Canonical `main` is `adc993310b22a598a12e6a914ca3fa3c4f3d1390`; docs-only PR #407 merged, exact main CI `49109904812` succeeded. Live application code remains `60126cc7cd364e1d98adf3ba79e122d4fac9b981` in Staging and Production; the docs-only Staging deployment attempt for `adc9933` was skipped.
- Fresh Railway health: both Staging and Production Online, one running replica, zero recent failures/issues, and no pending work.
- Read-only `public._migrations` checks: Production 223 rows and Staging 224 rows. All 223 current repository migrations are present in both through `20261213005200_barber_home_timeline.sql`; Staging has one historical extra entry `20261212000357_booking_reminders_chat_arrival.sql`. Preserve this entry; do not delete or replay migrations.
- Desktop clone was fast-forwarded to `adc9933` using the local Git object database after GitHub DNS failed; the worktree is clean. Public route smoke and visual evidence below were collected on app SHA `60126cc`.

- PR #405 exact CI `49064050684` and Landing WebKit `49064050665` passed; its application code is included in live app SHA `60126cc`. Main's current docs-only SHA is `adc9933` and its CI `49109904812` succeeded.
- Staging deployment `a9670602-f4c7-4424-8ede-acb9b212d387` and Production deployment `d83fa94c-d976-45d5-ad38-c890d53dfc78` remain SUCCESS on app SHA `60126cc`; the fresh Railway read confirms both are Online with no issues.
- Visual Staging review verified the pale hero panel is removed, device shadows remain, actual application screens appear in the devices, and APK/browser-install actions appear under the hero CTAs. Staging `/`, `/app`, `/ehlaqly.apk`, `/api/health` returned HTTP 200.
- Ten public Production routes on `60126cc` returned HTTP 200: `/`, `/app`, `/ehlaqly.apk`, `/api/health`, `/login`, `/barber`, `/barbers`, `/terms`, `/privacy`, `/delete-account`. APK response is 1,342,044 bytes with Android package content type.
- Staging synthetic account-deletion and cleanup checks passed, including immediate/scheduled flow and stale-token rejection; real social-provider OAuth re-registration remains unverified. #356 remains a P0 blocker. #368 remains deferred, V2 OFF.
- The earlier entries in this file are historical checkpoints; see `AI_CONTINUE_PROMPT.md` and `docs/MASTER_EXECUTION_TRACKER.md` for current operational status and remaining project work. Full project launch readiness is not certified.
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


## Checkpoint — 2026-12-12 17:55 Cairo, independent security work

Fresh connector verification, not inherited status:

- Main remains `09765e54e6711cee3fe6ed0e96e51071b996be6a`. Railway both SUCCESS: production `9e88b65e-a829-4bed-b767-02d004401f5b`, staging `96849b1d-4531-45f0-87b1-3693dd624f36`. This session verified deployment metadata, not fresh public HTTP smoke tests.
- Open PRs #358 (run 48990037846), #359 (48989976748), #360 draft (48990312478), #362 (48993761935), and newly created #363 draft. The first four CI runs returned failure with no recorded steps. Fresh log fetch for #362 job 150694051784 returned 404 BlobNotFound. Existing #361 and earlier annotation identify an Actions billing/allowance blocker. Do not increase spending or bypass CI. No new merge, migration or deployment from this session.
- Supabase production and staging ACTIVE_HEALTHY. Fresh production catalog query: 24 tombstoned profiles, zero public regular/partitioned tables without RLS, Subscription V2 gate false. Production security advisor counts: 43 mutable search paths, 170 anon-executable and 506 authenticated-executable SECURITY DEFINER findings, 109 RLS-enabled/no-policy info findings, 26 anonymous-access policy findings, one leaked-password protection warning, one extension-in-public finding. These are raw lint findings, not a count of confirmed vulnerabilities; some are deliberate RPC/public access. Review each against ACL and tenant checks.
- Confirmed #356 with isolated staging rollback transaction: inserted synthetic Auth user, deleted profile and matching Auth session; as authenticated with fixture JWT, direct profiles SELECT succeeded and ensure_profile changed tombstone's name. Assertions passed for reproduction, then ROLLBACK. Separate verification returned 0 synthetic users, profiles and sessions remaining. No actual user data accessed or changed. Live catalog shows require_live_session checks session/suspension but not deleted_at; own-profile and tickets policies do not gate on deleted_at. This is a real isolation gap, not merely an advisor warning.
- New security branch `security/deleted-account-request-guard` from exact main. Commit `394a27a7992db0131e3a091ffcca396ebf63fb3e` updates `src/lib/server/accounts.ts` requestUser: fail closed on Auth/profile errors or tombstone/suspension; still permit profile-less new OAuth/guest accounts. Commit `3d0f891f432f1ad538689c71ee989254ec5fd369` adds seven mocked tests in `src/lib/request-user.test.ts`. [Draft PR #363](https://github.com/mediazone2025-web/ehlaqly/pull/363). Not yet verified by full Vitest/CI, not merged/deployed. This closes no release gate. Check every caller and race between guard and service-key writes before considering it complete.
- Local full-suite fallback blocked: isolated execution container has Node, but cannot resolve github.com for git ls-remote and does not contain repo/dependencies. Do not present local full-suite results as passed.
- Commercial reconciliation: V2 draft catalog in current repo includes six candidate versions (including proposed Plus), while current owner brief lists five named plans; do not activate or silently resolve this conflict. Keep live catalog and historical entitlements unchanged. Business queue scope also requires reconciling latest approved UI versus retained entitlement; do not remove existing access.

### Next exact action

1. On #363, obtain current head and rerun required CI after #361 is resolved. Continue isolated work meanwhile. Review remaining direct RLS policies, SECURITY DEFINER RPCs (including whoami and other routines that bypass require_user), all server helpers and service-key writes. Design a central deleted-account gate preserving first-time signup and existing delete_my_account retry semantics (its current definition invokes require_user *before* the idempotent deleted_at check). Add regression tests for old JWTs, direct RLS, repeated/concurrent deletion, active accounts and newly registered identity. Prove with synthetic staging rollback; no production identity retirement until separately verified and authorized. Create migrations only with repository generator, update schema fingerprint and affected tests.
2. Resolve #361 billing gate (owner/Maher). Re-run exact-head CI on all reviewed PRs sequentially. Verify backup artifact/restore before any production migration. Do not mark #356 done based on the partial server guard.
3. Resume remaining refactor and subscription/admin/marketing scope from the earlier ordered plan. Whole-project verified completion remains unmeasured. The 89/91 and 52/64 documented metrics are not production acceptance percentages.

### Final verification for this checkpoint

- #363 latest inspected head `2ba6acd7f3ea9c2fc5dad33638afe5ec1cbf0e6b` (includes HANDOFF update), draft and mergeable; Actions run 48994384275 failed. #362 prior checkpoint head `bcd364c19d4398ae6d1cbe6ee6c3020e71549eed`, run 48994356929 failed. #356 issue comment 7655013872 records the reproduction and partial guard.
- Local targeted Node 22 `node --experimental-strip-types --test` harness ran the exact requestUser function text read back from GitHub with a mocked admin client: **7 passed, 0 failed** (active caller, no profile, guest, deleted, suspended, lookup failure, invalid/absent token). This is a standalone isolated behavior check, not execution of the repository Vitest file, TypeScript build or integration tests. Full CI remains mandatory.
- Recounted docs/refactor.md from main: 52 checked / 64 total (81.25%).
- No production writes, migrations, merges, new costs, or new deployment. #356 remains a launch blocker. Next: resolve Actions allowance, complete and test central RPC/RLS isolation and safe identity re-registration.


## Continuation checkpoint — 2026-12-12, account isolation

- GitHub main remains 09765e54e6711cee3fe6ed0e96e51071b996be6a; Railway production and staging still SUCCESS for that exact SHA.
- Draft [#363](https://github.com/mediazone2025-web/ehlaqly/pull/363), branch security/deleted-account-request-guard, latest inspected head `9f49bdcc93baaa7c158bfb8fa30c5a8df6a1e340`. Current Actions: 48995900086 completed/failure; previous run 48995789026/job 150700538241 failed before recorded steps. #361 remains blocking full CI. Local git DNS still unavailable.
- Actual changes: migration 20261212160109_deleted_account_isolation.sql gates deleted profiles in session_alive, applies restrictive policies on 15 affected public tables, preserves idempotent self-delete and guards whoami. Concurrent contributor's 20261212160203_deleted_account_isolation.sql complements it with suspended-account gating, specific session_ended messages and conditional profile upsert to prevent a stale concurrent update of a tombstone. Combined them without duplicate policies or rewriting shared history, preserving both changes. Commit 392390ba5a93dbbce9c5100de511c62a6fc20c5b updates migration manifest, OAuth link callback and tests. Commit 635a581d96882bf0962252e7cd6389f234585c82 reuses the server guard in shop photo upload and recovery-email flows and adds regression cases. HANDOFF.md updated.
- Fresh isolated staging tests: exact combined migrations followed by scripts/deleted-account-isolation-checks.sql passed; tombstoned own-profile read/write refused, repeated deletion harmless, active and fresh profile accepted, whoami denies retired identity, visitor catalog remains available. Earlier trial also passed explicit push-token read/write refusal. All SQL executed in BEGIN/ROLLBACK; verified zero fixture users, zero persisted policies and zero migration entries in both databases. Both migration blobs match the manifest. No production writes or deployment. Full repository tests and browser/provider signup have NOT been verified.
- Backup artifact 16537194318 (ehlaqly-20261211-1531, 2,321,252 bytes) exists and is not expired; expires 2027-01-10. Fresh restore drill and new backup still required. Do not equate artifact existence with restorability.
- Remaining P0: complete provider identity retirement and safe same-provider re-registration with synthetic accounts; review remaining service-key routes/RPCs that bypass central checks and cross-transaction deletion races. Do not close #356 until tested. Keep V2 OFF and existing subscriptions untouched.
- Next: account owner/Maher resolves #361 without unauthorized cost increase. Check exact current heads (concurrent contributors active). Run migration ordering and required CI; review #363 and pending #358/#359/#360/#362 sequentially. Do not skip tests or merge failures. Verify backup/restore before migration; staging first then production. Continue remaining refactor, subscription V2, Admin 3, marketing and final QA from original plan. No whole-project completion percentage certified.


## Continuation checkpoint — 2026-12-12 19:10 Africa/Cairo (17:10 UTC), full local verification & P0/P1 fixes

- **Baseline:** `origin/main` remains `09765e54e6711cee3fe6ed0e96e51071b996be6a` (#357). Fresh GET `/api/health` returned `{"ok": true}` on both `https://ehlaqly.com` and `https://ehlaqly-staging-staging.up.railway.app`. Local baseline on `main` (LF line endings): `npm ci` (0 vulnerabilities), `tsc --noEmit`, `migration-order`, and `vitest run` **771/771 passed**.
- **P0 CI/CD Blocker (#361 / #365):** Confirmed on latest run `48997758575` (job `150706935824`, 0 steps) via GitHub check-run annotation: *"The job was not started because recent account payments have failed or your spending limit needs to be increased."* Current CLI account (`qpMAHMOUDqp`) has `push` permission only (`admin: false`), so billing/runner registration requires the repository owner (`mediazone2025-web`). No PRs merged to `main` while required CI is blocked.
- **P0 Security Hardening on #363 (`security/deleted-account-request-guard`, new head `83276b7`):**
  - Full local Vitest on prior head `9f49bdcc` exposed 3 failing tests in `src/lib/db.billing.test.ts` (outdated error regexes on lines 3211/3234 and restrictive policy count on line 7702).
  - Security audit also uncovered 5 SQL bypasses and 3 server routes bypassing `requestUser(req)`:
    - Added migration `supabase/migrations/20261212165252_deleted_account_isolation_helpers.sql` (manifest updated to 217 migrations, blob `52d40324ec1d1e5186f72a5f64f8bac051303190`): gates `platform_role` on `suspended_at is null`, gates `is_shop_staff` / `is_shop_owner` on `session_alive()`, adds `require_live_session()` to `booking_chat_badges`, and guards `shop_state` staff/personal fields with `session_alive()`.
    - Routed `src/app/api/booking-chat/user.ts`, `src/app/api/admin/delete-account/route.ts`, and `src/app/api/admin/purge-shop/route.ts` through `requestUser(req)`.
    - Updated `src/lib/db.billing.test.ts`, `src/lib/server/admin-delete-routes.test.ts`, and added `src/app/api/booking-chat/user.test.ts`.
  - **Local verification on `83276b7`:** `migration-order` OK, `tsc --noEmit` OK, `eslint .` 0 errors, `vitest run` **786/786 passed** (410 PGlite DB tests; `a11y.test.ts` re-verified at 938ms), `NEXT_TELEMETRY_DISABLED=1 next build` **PASS** (82/82 static pages).
  - **Still open for #356:** required GitHub CI on `83276b7`, synthetic staging Google/social re-registration end-to-end test, and post-merge staging -> production rollout.
- **P1 Open PRs — Full Local Verification Matrix:**
  - **#358 (`perf/lazy-shop-editor`, `0aba9501`):** `migration-order` + `tsc` + `eslint` + `vitest` **771/771 passed**. Ready for CI once #361 unblocks.
  - **#359 (`feat/marketing-contact-guide`, new head `297135d`):** Caught real `TS2345` compile error in `src/app/barber/page.tsx:1107` (`ios` typed `boolean | null` passed to `canPreviewPromotion`). Fixed (`!!ios`), committed and pushed `297135d`. Re-verified: `migration-order` + `tsc` + `eslint` + `vitest` **780/780 passed**.
  - **#360 (`feature/subscription-v2-paid-periods`, `5aeebf6f`):** `migration-order` + `tsc` + `eslint` + `vitest` **775/775 passed** (411 PGlite DB tests). **Merge-order note:** its migrations (`20261212143606`, `20261212151211`) sort before `#363`'s (`160109`, `160203`, `165252`); if `#363` merges first, renumber `#360`'s two migrations via `node scripts/new-migration.cjs` and refresh `database-types.manifest.json`. V2 gate remains OFF.
  - **#364 (`feat/barber-smart-home`, `9323a77e`):** `migration-order` + `tsc` + `eslint` + `vitest` **773/773 passed** (Package A verified locally; Packages B–F remain open).
- **Exact Next Action (once owner unblocks #361):**
  1. Owner resolves GitHub Actions billing/allowance OR enables the isolated ephemeral Linux runner per `#365` (`docs/SELF_HOSTED_RUNNER_GUIDE.md`).
  2. Run green CI and squash-merge in dependency order: `#365` (if runner/CI opt needed) -> `#363` (P0 security; apply 3 migrations to staging then production after fresh backup/restore check) -> `#358` -> `#359` -> `#364` (resolve minor `src/app/barber/page.tsx` overlap with `#358`/`#359`) -> `#360` (renumber migrations after `#363`, keep V2 gate OFF) -> `#362`.
  3. After `#363` deploys to staging, execute synthetic Google/social re-registration verification before closing `#356`, then continue Refactor remaining 12 items, Smart Home B–F, Subscription V2 remaining phases, and Admin 3.0.


## Post-merge checkpoint — 2026-12-12 20:05 Africa/Cairo (18:05 UTC), 6/6 code PRs green & merged

- **Repository transferred to `https://github.com/7amedgaming-dot/ehlaqly`** (fresh Actions allowance; `#361` closed).
- **Merged to `main` in strict dependency order (every PR passed full 14-step GitHub CI including `tsc`, `lint`, `vitest`/PGlite, `next build`, and Playwright E2E on its exact head):**
  1. **#365** (`e3c4e74`, CI `48997758575`): hourly uptime, PR concurrency, opt-in isolated Linux runner. Closed **#361**.
  2. **#363** (`49e4475`, CI `49004775194`): P0 deleted/suspended account isolation (3 migrations: `20261212160109`, `20261212160203`, `20261212165252`; 15 restrictive RLS policies; `requestUser` on all privileged routes).
  3. **#358** (`e4fec8b`, CI `49005268929`): lazy-load `ShopEditor` (refactor part 9).
  4. **#359** (`6650d51`, CI `49005843580`): marketing WhatsApp enquiries & interactive user guides (fixed `TS2345` in `src/app/barber/page.tsx:1107`).
  5. **#364** (`766a9cf`, CI `49006487221`): Barber Smart Home Package A (Premium Smart Dashboard Bento layout).
  6. **#360** (`aebd147`, CI `49007104464`): Subscription V2 paid periods & monthly quota capacity (migrations renumbered cleanly to `20261212175901`, `20261212175902`; V2 gate remains **OFF**).
- **Pending DB migrations on `main` (5 new migrations to apply staging -> production from clean `main` checkout):**
  1. `20261212160109_deleted_account_isolation.sql`
  2. `20261212160203_deleted_account_isolation.sql`
  3. `20261212165252_deleted_account_isolation_helpers.sql`
  4. `20261212175901_subscription_v2_paid_periods.sql`
  5. `20261212175902_subscription_v2_quota_capacity.sql`
- **Exact Next Action:**
  1. Merge this final handoff PR (`#362`) after green CI.
  2. From an up-to-date `main` checkout with `.env.local` DB credentials: apply the 5 migrations to **Staging first** (`node scripts/db-migrate.cjs` + `--check`), deploy Staging on Railway, run smoke tests + synthetic Google/social re-registration check for `#356`.
  3. After fresh backup/restore drill & staging verification: apply the 5 migrations to **Production**, deploy Production on Railway, verify `/api/health` and live flows, then close `#356` once all acceptance criteria pass.
  4. Continue remaining scope: Refactor remaining 12 items (`docs/refactor.md`), Smart Home Packages B–F, remaining Subscription V2 phases (gate stays OFF until commercial approval), and Admin Dashboard 3.0 (A3.1–A3.11).

## Release rollout preflight — 2026-12-12 20:14 Africa/Cairo

- Canonical GitHub repository confirmed by connector: [7amedgaming-dot/ehlaqly](https://github.com/7amedgaming-dot/ehlaqly). Main at `4b5b334986e2b94ff491afcd7f1aa91d8d0618ff` (#362). Verified all seven previously open PRs are merged, with successful exact-head CI: #365 (49004682791), #363 (49004775194), #358 (49005268929), #359 (49005843580), #364 (49006487221), #360 (49007104464), #362 (49007748512). Zero open PRs at preflight; #356 remains the sole open issue, #361 is no longer open. Main push CI 49008319490 was in progress at last read; verify completion before release.
- **Deployments lag main.** Railway production `9e88b65e-a829-4bed-b767-02d004401f5b` and staging `96849b1d-4531-45f0-87b1-3693dd624f36` still report SUCCESS on old SHA `09765e54e6711cee3fe6ed0e96e51071b996be6a`. Both service source configs still show `mediazone2025-web/ehlaqly`, branch main; check access for the transferred repository and update the source for staging first after the migration gate. No source changes or new deployments made in this session.
- Live DB ledger comparison: production 214 entries, staging 215 (one historical staging-only migration); **none of the five new merged migrations** is recorded in either environment. All five file hashes at 4b5b334 match the committed database-types manifest.
- Executed the exact five merged SQL files in chronological order on staging inside rollback-only transactions. Ran each of `scripts/deleted-account-isolation-checks.sql`, `scripts/subscription-v2-paid-period-checks.sql`, and `scripts/subscription-v2-quota-checks.sql` in its own BEGIN/ROLLBACK transaction with the five migrations. **All three passed**. The first combined attempt correctly failed because the paid-period and quota scripts both drop the same release-gate constraint; they require independent transactions, not sequential execution within a single transaction. No persistent changes. Rechecked both databases: zero applied new migrations, zero live_account_guard policies, zero test identity fixtures of the generated UUID email pattern, V2 gate false.
- Backup artifact 16537194318 still present and unexpired; restore drill not performed. Container git ls-remote for the new canonical repo fails DNS, and no clean checkout or dependency installation is available here. Do not bypass the repository's migration runner or write directly to production. Use the authorized existing developer checkout with .env.local protected; do not expose credentials in chat.
- **Exact next step** on the authorized checkout: verify git status and correct canonical origin (do not overwrite local work); git fetch origin main, switch to main and git pull --ff-only. Confirm latest main CI green. Run `node scripts/db-migrate.cjs --check --staging`, `node scripts/db-migrate.cjs --staging`, and `node scripts/db-migrate.cjs --check --staging`. Reconnect only the staging service to the transferred repo if necessary; confirm no unrelated staged changes and deploy verified main. Test health, auth lifecycle, real synthetic social re-registration, quota gate OFF, booking and dashboard journeys. Then verify fresh backup and restore before production migration with `node scripts/db-migrate.cjs` and `node scripts/db-migrate.cjs --check`; reconnect/deploy production and verify SHA and live flows. Do not close #356 until all its acceptance criteria pass.
- Remaining scope after the 2026-12-13 rollout: Smart Home C–F; Subscription V2 lifecycle/quota/add-ons/branches/rewards/grace/UI/admin and final transition (gate OFF); Admin 3.0 A3.1–A3.11; staging Supabase service-role key correction; backup/restore drill and full launch acceptance. Refactor code work is closed with two non-code follow-ups (Auth dashboard rate limits and deferred nonce CSP). Implementation percentages do not certify production readiness.


## Repository source reconnection checkpoint — 2026-12-12

- Main `39b486f64795e72a472ac2db58b8c653c4db2e76` includes #367 Auth soft-delete helper, push CI 49009682369 completed/success. #356 is closed in GitHub; that does not establish live provider re-registration acceptance. Verify a synthetic real provider lifecycle on staging and retry behavior before claiming complete security readiness; never retire historical production identities automatically.
- Owner granted Railway repository access. The connector successfully staged one source change (patch `cc48649a-fba3-4507-b4eb-377c85f99d37`) in staging service `ehlaqly-staging` to `7amedgaming-dot/ehlaqly`, branch main. Read-back confirms it is pending; no deployment triggered. Production unchanged. Both live deployments still at 09765e5.
- Rechecked DBs: staging 215 / production 214 migration entries, none of the five pending names applied, zero live_account_guard policies, subscription V2 OFF on both. Local git ls-remote still fails DNS. Do not activate staging source before running approved migrations on an authorized up-to-date main checkout; use `node scripts/db-migrate.cjs --check --staging`, `node scripts/db-migrate.cjs --staging`, then `node scripts/db-migrate.cjs --check --staging`. After staging smoke tests and verified fresh backup/restore, proceed with production. No credentials should be pasted in chat. No persistent DB writes or new spend.
- #366 documentation CI passed on earlier head; reconciled documentation with latest main without overwriting #367 changes. #369 QR poster has CI pending; #368 subscription UX is explicitly deferred until V2 plans are ready. Do not accelerate activation or invent commercial terms.

## Alternative execution path — GitHub-hosted staging migration runner

Added manual `.github/workflows/staging-migrations.yml`, staging-only credential guard and fixture checks, and `docs/CLOUD_STAGING_MIGRATIONS.md` to #366. This uses the existing main-only migration runner, no SQL bypass. Exact latest main push CI must be green, check is default, apply is explicit, no production connection or new hosting cost. Repository owner must provide the staging session-pooler URL as the GitHub secret STAGING_DATABASE_URL (presence cannot be read through current connector). Workflow dispatch is not exposed by current connector; owner can launch it from Actions once merged. No migration or deployment performed yet. Railway staging source remains staged pending database migration.

## Local execution checkpoint — 2026-12-12

- Refreshed canonical main: c7544e1df22984a4382d660aa781748279c8143e, push CI 49024318715 successful. #358/#359/#360 and subsequent refactor PRs are already merged. Do not duplicate them. Only #369 was open at the latest inventory.
- Branch fix/photo-bitmap-cleanup fixes bitmap lifecycle in src/lib/shrink-photo.ts; src/lib/shrink-photo.test.ts adds three regressions, all reproduced failing before the fix. Full local current suite: 87 files, 818 tests passed. Earlier 2 provenance failures were Windows CRLF checkout bytes; canonical Git bytes restored, no SQL/manifest modification or weakened tests.
- Railway still reports production/staging on 09765e5; staging ledger remains 215 with latest 20261212142303. Six current-main migrations are pending including desk_boot_and_batch_saves. No DB writes or new deployment made here. STAGING_DATABASE_URL is absent from repository secret names; owner asked to configure it or identify authorized local credentials path, without sharing secret values.
- Started approved existing Nightly backup workflow run 49024579829. Completion, encryption/archive validation and isolated restore results pending. Known local private-key path from ROLLBACK_PLAN exists; never print/copy it into repository.
- Whole-project launch acceptance remains unmeasured. Original 89/91 and refactor checklist values are documentation counts, not live acceptance. Remaining: safe migration/deploy, provider lifecycle verification, backup/restore, commercial V2 completion (OFF), Smart Home B-F, Admin 3.0 and full device QA.


## Latest verified checkpoint — 2026-12-13

- Canonical main: `08feb838af39c08da37770229023a2baf90b5d17`, #384 merged. Exact-head PR CI `49034415509` and main push CI `49034867631` passed: 87 Vitest files / 821 tests, 56 Playwright E2E, audit, TypeScript, lint and production build.
- Railway Staging deployment `fe37caff-a626-4b27-a516-3c6a48653578` and Production deployment `171921a3-6f9d-4a73-874e-d7e772fc15e5` both SUCCESS on the same SHA. Both environments report online, one running replica and zero Railway service issues. No migration was applied for #384.
- Staging-only operational issue predates #384: `account_deletions_due` logs `Invalid API key` each minute on the previous and current staging deployments. The same log search returned no matching Production errors. Owner must correct the staging Supabase service-role configuration without exposing the secret. Production deployment was successful and no corresponding error was observed.
- Subscription V2 release gate remains OFF in both Supabase environments; no plan prices or commercial terms changed.
- Next feature work: Smart Home Package C, followed by D–F; then resume the approved remaining Subscription V2 and Admin 3.0 plans in their registered order.

## Latest verified checkpoint — 2026-12-13 03:00 Africa/Cairo (Smart Home C live, Package D PR #391)

- Canonical `main` is `573972b` (PR `#390` recorded live Smart Home C rollout on `923c015`: migrations `20261212224957` and `20261213000100` applied in both DBs; Railway Staging `e3132460` and Production `677086be` SUCCESS/Online; main CI `#49048073861` green).
- Open issues: only `#368` (Subscription V2 UX — explicitly blocked until V2 catalog/checkout and owner commercial approval). Both P0 issues `#356` and `#361` are closed. Refactor is closed at code level (62/64).
- Smart Home Package D implemented in PR `#391` (`feat/smart-home-package-d`): adds `20261213005200_barber_home_timeline.sql` (extends `shop_dashboard` upcoming items with `chair_id`, `barber`, `group_id`, `arrival`, `late_min`, `can_chat`, limit 20, keeping `require_staff` and `authenticated`-only grants), Cairo timezone schedule/countdown helpers, real status/arrival pills, and strictly permission/state-gated `shop_arrived` / `shop_start_next` / `shop_call_simple` / `openBookingChat` actions, plus unit, PGlite DB, and Playwright E2E tests.
- Next rollout after `#391` CI passes and merges: apply `20261213005200_barber_home_timeline.sql` to Staging first -> deploy Staging -> verify -> apply to Production -> deploy Production -> verify live. Subscription V2 gate stays OFF; no pricing or commercial changes.
# Commercial V2 continuation — verified against main `6118448`

This section supersedes the historical progress and blockers below. Repository: `7amedgaming-dot/ehlaqly`.

- Commercial progress is **97.5%**, rounded to 98%, the equal-weight average of `95,100,100,100,100,100,100,100,100,80`. This is not whole-project launch readiness. Do not raise the counter without closing the documented acceptance gates.
- #649 is merged at `6118448ef1daf6af01581286a557c3f00126088b`. Direct database reads confirm its migration and effective-plan lookup in both environments; Production shop codes 1088–1091 resolve to 100. Repository migrations: 290; Production ledger: 290; Staging: 291, including its historical extra row. Exact filename comparison remains to be recorded.
- Railway reports SUCCESS for this SHA in both environments: Production `b5a7e82e-2531-4660-967b-cce0ec416f36`, Staging `efd63cd6-bf03-4feb-b1dc-f15dc2b24c7e`. #650 is documentation-only with no reported checks, consistent with the repository's Markdown path exclusions; still open at review.
- Latest observed nightly backup run `50564621743` succeeded. This proves backup creation, not restoration. The documented private key path is unavailable. Never ask for the key in chat or overwrite a shared database to test recovery.
- Existing browser has no signed-in Staging barber session. `/barber` displays the sign-in gate. Authenticated acceptance remains open. No test credentials were found in the current checkout; do not create or reset them without the appropriate authorization.
- Current work branch: `test/commercial-v2-release-acceptance`. Focus: commercial stages 1/10, subscription plan item 12, launch L05-13/L05-14. Add six-plan V2 browser regression coverage, run checks, and record exact results. Existing `e2e/plans.spec.ts` primarily covers the legacy four-plan catalog.
- Avoid duplicating concurrent #651 (booking read performance) and #646 (landing layout). Do not reapply old account-deletion or V2 cutover work. The approved later V2 decision is recorded in the commercial plan; do not revive superseded new-shops-only restrictions.

## Exact next steps

1. Finish and run local six-plan subscription browser regression, TypeScript, unit/DB tests, lint and migration ordering; obtain exact-head CI before merging application/test changes.
2. Use an existing authorized Staging barber login to verify subscription and promotion screens against live data. Keep real payments, pricing and subscriptions unchanged. Synthetic fixture tests cannot close this gate.
3. When the owner makes the documented backup key available locally, rehearse a recent backup in an isolated disposable database and verify schema, grants and business records. Preserve Staging and Production.
4. Reconcile the commercial plan and this handoff after every milestone; push updates. Keep stages 1=95%, 10=80% until their full remaining acceptance is evidenced.

## Historical handoff (superseded where it conflicts above)


### Six-plan browser regression

Added `e2e/subscription-v2-acceptance.spec.ts` using the local fixture gateway. It checks the six plan cards, monthly and annual prices, first-payment amounts and selection. The focused Playwright test passed locally. This covers synthetic UI data only. Authenticated Staging acceptance and the recent-backup restore drill remain open.
