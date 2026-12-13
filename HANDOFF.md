Last verified 2026-12-13 23:45 (Africa/Cairo). Canonical repository: `7amedgaming-dot/ehlaqly`. Current main and app SHA `dd9546668b2d749b61633a391b252a29d5760081` includes merged PR #414. Exact-head CI `49116693106` and main CI `49117050724` passed. Railway Staging deployment `13cecd57-ce0b-4d52-b48c-7741c050658d` and Production deployment `28d6dd7d-ee1e-4bfd-a6e6-a93aedf7b68f` are SUCCESS/Online with one running replica each and no warnings. No migration; authenticated visual walkthrough was not performed. #356 remains P0 pending genuine provider OAuth acceptance; #368 stays deferred with Subscription V2 OFF. Full launch readiness is not certified.

Last verified 2026-12-13 15:32 (Africa/Cairo). Canonical repository: `7amedgaming-dot/ehlaqly`. Current main `a0588eed89a0fdcf920abd0a57b4720999945b93` includes merged PR #412 test/doc coverage; live app SHA remains `b2968425ead5d429d320688b54713bdb0e55b865` from Smart Home E #410. PR #412 exact-head CI and main CI passed. Railway Staging deployment `d809f5a5-9af5-4149-aa11-e8be9e1d541a` and Production deployment `0ad3c931-82c7-4794-8e4e-b0e7a0c1e1b1` are SUCCESS with healthy startup; test/docs-only `a0588` was skipped by Railway. No migration was required. Staging HTTP logs include internal 200 responses; an authenticated visual walkthrough was not performed. #356 remains a P0 launch blocker pending genuine provider OAuth acceptance; #368 remains deferred with Subscription V2 OFF. Full project launch readiness is not certified.

## The goal

Complete the approved Ehlaqly 2.0 requirements and the owner-approved Smart Home A–F packages without changing the four approved plans, their prices/limits, historical records or existing customer bookings. Work one phase/part and one PR at a time; a feature is not complete until CI, migration (if any), deployment and runtime verification all pass.

## Where things stand

- Owner decision 2026-12-13: cancel the support chatbot (H101 / R24.1–R24.2). PR #417 removes it from shared customer/barber Help and admin controls, retains WhatsApp/email, tickets, guide, videos, public website FAQ and booking chat. Regression E2E asserts no bot RPCs. No database migration or record deletion. Initial checks: WebKit and E2E pass; static failed because a pre-existing D test's `now() + 30 minutes` appointment crossed Cairo midnight. The fixture now uses Cairo noon; local `npm test` passes 88 files / 834 tests. Updated CI is pending. #416 docs merged at `3621b796` after exact-head green CI. Current published application remains `dd954666` until a new verified release.

- Signature Premium #401, transparent backdrop #403, product demo #402, installation/SEO #404, and actual hero screens #405 are merged. #405 exact-head and main application CI/WebKit are green; both Railway environments run `60126cc7cd364e1d98adf3ba79e122d4fac9b981` successfully.
- Staging visual QA confirms the phone/laptop mockup blends into the landing background with device shadows preserved. Install actions show APK and browser-install paths. Staging `/`, `/app`, `/ehlaqly.apk`, and `/api/health` returned HTTP 200.
- Ten public Production routes returned HTTP 200: `/`, `/app`, `/ehlaqly.apk`, `/api/health`, `/login`, `/barber`, `/barbers`, `/terms`, `/privacy`, and `/delete-account`. APK response size is 1,342,044 bytes.
- Railway Staging Supabase credential issue was repaired. Synthetic immediate and scheduled deletion, Auth soft-delete, stale-token rejection and cleanup passed. No real provider OAuth re-registration has been completed; #356 remains a P0 blocker.
- #368 remains deferred. Subscription V2 is OFF and pricing/entitlements are unchanged.
- Smart Home A–E and landing hero sequence #397–#410 are merged; Smart Home F is in progress. #412 covers preference/viewport combinations; #414 adds keyboard-accessible focus handling to the customization dialog and is deployed to both environments. Remaining approved work includes the full plan/role matrix, branch switching, measured bundle/request performance, documented refactor/security leftovers, Auth provider acceptance, admin requirements and device/accessibility launch checks; see `AI_CONTINUE_PROMPT.md` and `docs/MASTER_EXECUTION_TRACKER.md`.
## Waiting on another phase

| Requirement / item | Waits for |
| --- | --- |
| Issue #368 | Subscription V2 catalog and checkout ready, then explicit owner approval of commercial terms. |
| Subscription V2 phase 02b-2b-2 and phases 03–12 | Prior V2 groundwork; keep gate OFF and prices/subscriptions unchanged until release gates are met. |
| R9.5 | Owner-managed Google and Supabase settings. |
| R26.3 | Owner enrollment and activation of admin MFA. |
| R27.8, R30.1, R31.2 | Staging acceptance, backup/restore and rollback readiness, and owner release approval. |
| Refactor part 6 Auth limits / CSP | Dashboard access for Auth limits; nonce CSP remains intentionally deferred pending a future need. |
| Admin Dashboard 3.0 A3.1–A3.11 | Refactor/security gate, A3.1 evidence, A3.3 before A3.4, and owner money rules for A3.6/A3.7. |

## Files involved

- Smart Home: `docs/BARBER_SMART_HOME_PLAN.md`, `src/components/barber/Dashboard.tsx`, `src/components/barber/smart-home-lib.ts`, `src/components/barber/report-insights.ts`, `src/components/barber/report-insights.test.ts`, `src/components/barber/SalesReport.tsx`, `src/components/barber/desk/Desk.tsx`, `src/lib/db.billing.test.ts`, `e2e/smart-home.spec.ts`.
- Booking contracts to inspect for D: `shop_dashboard`, `tickets`, `chairs`, `booking_arrival`, `booking_chat_head`, existing desk start/accept actions, and their live migration definitions.
- Tracking: `docs/MASTER_REQUIREMENTS.md`, `docs/REMAINING_EXECUTION_PLAN.md`, `docs/PROGRESS_TRACKER.md`, `docs/IMPLEMENTATION_PLAN.md`, `plan.md`, `HANDOFF.md`.
- V2: `docs/SUBSCRIPTION_V2_PLAN.md`, `docs/SUBSCRIPTION_V2_HANDOFF.md`, `docs/SUBSCRIPTION_V2_TEST_REPORT.md`.
- Release: `AGENTS.md`, `docs/railway.md`, `docs/CLOUD_STAGING_MIGRATIONS.md`, `docs/ROLLBACK_PLAN.md`.

## What changed (this round)

- Owner approved the A4 Ehlaqly door QR design. Independent branch `fix/approved-door-qr-identity` adapts it as print-safe vector decoration with centered official logo, blue/navy/red sweeps, white QR card and dynamic shop name/link; existing QR generation, referral parameter, print isolation, plan access and WhatsApp sharing unchanged. Added preview/print E2E assertions. Exact-head CI passed and #393 merged; staging and production deployment verification pending. #392 closed unmerged as overlapping work. The approved photographic mockup is a visual reference, not embedded; the implementation is a simplified vector adaptation.

- Merged #388 with per-person/per-shop home module ordering/visibility, permanent sections route, preserved inaccessible slots, permission-filtered favorites and presentation-only simple/full mode.
- Merged #389 to pin `search_path = public` on the two internal immutable helpers and reassert browser-role revokes.
- Verified exact-head/main CI #49043877988 (825 Vitest, 57 E2E, TypeScript, lint, audit, build).
- Verified both migrations in both database ledgers, helper/setter grants, `shop_home_prefs` RLS and Supabase advisor baseline (43 mutable-search-path findings).
- Verified Railway Staging and Production deployments on main `923c015` are SUCCESS/Online. No price, plan, entitlement, booking, subscription or customer-data mutation was made by this C rollout.

## What failed and why

- CI #49042035997 found a non-unique Playwright locator («الأرقام» matched the home shortcut and dialog chip). It was scoped in the follow-up and the complete exact-head suite passed before merge; no known C test failure remains.
- The first Staging security-advisor run found two new mutable-search-path warnings on the internal helper functions. PR #389 added a fixed search path and revoked browser-role execution; the advisor count returned to the Production baseline of 43 in both environments.
- The previously recorded Staging account-deletion cron `Invalid API key` was repaired by replacing the malformed Staging configuration. Synthetic scheduled deletion and cleanup passed; the fresh Railway health check reports no service issues. This does not replace the genuine-provider acceptance still required by #356.
- Manual browser walkthrough of the live site was not independently performed in this session; Railway service health and CI's 57 E2E tests passed. Do not claim a manual UI check.

## Next step

1. Continue with Smart Home F from `docs/BARBER_SMART_HOME_PLAN.md`: verify all plan/role combinations, financial privacy, branch switching, responsive widths, RTL/LTR, themes, accessibility and booking actions.
2. PR #410 reuses scoped report data and passed exact-head/main CI, E2E, typecheck, lint, audit, build and Landing WebKit. PR #412's theme/direction/motion/viewport matrix passed exact-head and main CI. It changed tests/docs only; no new deployment or migration was required.
3. No authenticated visual walkthrough was performed. Record any owner-assisted Staging acceptance separately.
4. Do not claim full launch readiness until Smart Home F, issue #356 provider re-registration, refactor/security/admin work and native-device checks are resolved.
5. Keep Subscription V2 OFF and leave issue #368 deferred until catalog/checkout and commercial approval prerequisites are met.
