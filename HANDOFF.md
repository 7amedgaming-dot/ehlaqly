# HANDOFF

Last updated 2026-12-13 (Africa/Cairo). Canonical repository: `7amedgaming-dot/ehlaqly`. Start the next session with [docs/NEXT_SESSION_PROMPT.md](docs/NEXT_SESSION_PROMPT.md). Current active work is Smart Home Package C, PR #388; do not start another phase until this PR is merged, migrated and deployed.

## The goal

Complete the approved Ehlaqly 2.0 requirements and the owner-approved Smart Home A–F packages without changing the four approved plans, their prices/limits, historical records or existing customer bookings. Work one phase/part and one PR at a time; a feature is not complete until CI, migration (if any), deployment and runtime verification all pass.

## Where things stand

- Canonical `main` is `843a7f2`. Smart Home A (#364) and B (#384) are merged and deployed to both Railway environments. Latest verified deployments: Staging `fe37caff-a626-4b27-a516-3c6a48653578`, Production `171921a3-6f9d-4a73-874e-d7e772fc15e5`, both on the B merge SHA `08feb838`.
- Smart Home C is implemented on `feat/smart-home-package-c`, PR [#388](https://github.com/7amedgaming-dot/ehlaqly/pull/388). It adds per-person/per-shop home-module order and visibility, permanent «كل الأقسام», permission-filtered favorite shortcuts, presentation-only simple/full mode, and parent-state synchronization so settings survive navigation. Migration: `20261212224957_barber_home_modules.sql`.
- CI #49041557001 passed on the prior head: 87 Vitest files / 825 tests and 57 Playwright E2E tests, plus TypeScript, lint, audit and build. The docs-updated run #49042035997 failed one strict-mode locator in the navigation E2E test (two «الأرقام» buttons were matched); the selector is corrected in the follow-up commit. Wait for latest exact-head CI before merge.
- Package C migration is not applied and neither environment has Package C code deployed. Read-only ledger counts before the migration: staging 221, production 220; repository main has 220 migration files. Staging retains one historical unmatched ledger entry; do not delete it without reconciliation.
- Latest encrypted backup workflow #49024579829 succeeded and has an artifact. The documented isolated restore drill was completed on 2026-12-08 (see [rollback plan](docs/ROLLBACK_PLAN.md)). Preserve the backup key outside GitHub and never expose it.
- Subscription V2 PR #360 is merged. V2 remains OFF; phase 02b-2b-2 and phases 03–12 remain open. No price or subscription activation change is authorized by this work.
- GitHub issue #368 is the only open issue found. Its own instructions defer its UI work until the new Subscription V2 catalog/checkout is ready and commercial terms are approved. Do not bypass that dependency.
- Refactor is closed at code level. Supabase Auth rate-limit dashboard review still needs an account with access; nonce CSP is deliberately deferred. Admin Dashboard 3.0 remains behind its A3.1/refactor gate and the owner's money rules.
- Pre-existing staging-only issue: `account_deletions_due` logs `Invalid API key`; the same error existed before Smart Home B and is not present in Production. Fix staging service-role configuration before relying on staging deletion-flow tests.

## Waiting on another phase

| Requirement / item | Waits for |
| --- | --- |
| Issue #368 (door QR / subscription UI follow-up) | Subscription V2 catalog and checkout ready, then explicit owner approval of commercial terms. |
| Subscription V2 phase 02b-2b-2 and phases 03–12 | Prior V2 groundwork; keep gate OFF and prices/subscriptions unchanged until release gates are met. |
| R9.5 | Owner-managed Google and Supabase settings. |
| R26.3 | Owner enrollment and activation of admin MFA. |
| R27.8, R30.1, R31.2 | Staging acceptance, backup/restore and rollback readiness, and owner release approval. |
| Refactor part 6 Auth limits / CSP | Dashboard access for Auth limits; nonce CSP remains intentionally deferred pending a future need. |
| Admin Dashboard 3.0 A3.1–A3.11 | Refactor/security gate, A3.1 evidence, A3.3 before A3.4, and owner money rules for A3.6/A3.7. |

## Files involved

- Smart Home: `docs/BARBER_SMART_HOME_PLAN.md`, `src/components/barber/Dashboard.tsx`, `src/components/barber/desk/Desk.tsx`, `src/components/barber/home-lib.ts`, `src/lib/db.billing.test.ts`, `e2e/smart-home.spec.ts`, migration `supabase/migrations/20261212224957_barber_home_modules.sql`.
- Tracking: `docs/MASTER_REQUIREMENTS.md`, `docs/REMAINING_EXECUTION_PLAN.md`, `docs/PROGRESS_TRACKER.md`, `docs/IMPLEMENTATION_PLAN.md`, `plan.md`, `HANDOFF.md`.
- V2: `docs/SUBSCRIPTION_V2_PLAN.md`, `docs/SUBSCRIPTION_V2_HANDOFF.md`, `docs/SUBSCRIPTION_V2_TEST_REPORT.md`.
- Release: `AGENTS.md`, `docs/railway.md`, `docs/CLOUD_STAGING_MIGRATIONS.md`, `docs/ROLLBACK_PLAN.md`.

## What changed (this round)

- Added a validated `shop_home_modules_set` RPC, module hide/order columns, and a `shop_home_status` response extension. The RPC is authenticated-only and calls `require_staff`; preference rows remain inaccessible directly to browser roles.
- Added module ordering/visibility controls, preserved inaccessible slots and the permanent sections route, reused existing permission-filtered favorites, and kept simple/full mode presentation-only.
- Fixed state synchronization between Dashboard and Desk so saved module preferences persist after navigating away and back.
- Added helper, PGlite authorization/tenant-isolation and Playwright navigation-persistence coverage. Fixed the type-safe reorder helper, duplicate English translation keys, anon-function allowlist, worker preference expectation and exact E2E selector.
- Updated the Smart Home and master-plan tracking documents and added the Package C app/schema rollback-compatibility entry in `docs/ROLLBACK_PLAN.md`. No live database migration, pricing edit, subscription activation or customer-data mutation has been performed.

## What failed and why

- Earlier CI attempts exposed TypeScript duplicate keys/type inference, a worker preference expectation, and non-unique Playwright locators. The first fixes passed #49041557001; #49042035997 found a second strict-mode collision between the home shortcut and the dialog chip, now fixed with a scoped first-match selector. Latest exact-head rerun is pending.
- Documentation commits followed that passing code-head run, so the new exact-head CI must finish green before merge.
- Staging cron `account_deletions_due` has a pre-existing invalid service-role key; this is separate from Package C.
- No unresolved Package C code failure is currently known. If CI, migration, security advisor or deployment fails, stop and diagnose; do not skip checks or alter applied migrations.

## Next step

1. Check the latest exact-head CI for PR #388. If green, squash-merge it and delete the feature branch.
2. From the newly updated `main`, apply only `20261212224957_barber_home_modules.sql` to Staging first; verify the `public._migrations` ledger, function grants (authenticated allowed; anon/public denied), RLS and Supabase advisors.
3. Deploy Staging from `main`; verify `/api/health`, sign-in, module order/hide, favorite shortcuts, navigation away/back, Basic/Pro/Business/System Only permissions, and mobile/desktop RTL/LTR.
4. After staging acceptance and the latest encrypted backup, apply the same migration to Production, deploy Production, and smoke-test `ehlaqly.com`. Record exact commit, migration ledger and Railway deployment IDs.
5. Only then mark Package C complete and start Package D (booking timeline and authorized booking actions). Continue E and F one PR at a time. After Smart Home C–F, resume Subscription V2 with its gate OFF; issue #368 stays blocked until its prerequisites are ready.
