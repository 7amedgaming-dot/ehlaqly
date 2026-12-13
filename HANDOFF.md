# HANDOFF

Last updated 2026-12-13 06:10 (Africa/Cairo). Canonical repository: `7amedgaming-dot/ehlaqly`. Continue from [AI_CONTINUE_PROMPT.md](AI_CONTINUE_PROMPT.md) and [MASTER_EXECUTION_TRACKER.md](docs/MASTER_EXECUTION_TRACKER.md). Main and Production SHA `60126cc7cd364e1d98adf3ba79e122d4fac9b981` (PRs #405/#406) run successfully; application CI/WebKit passed on #405's exact main commit `030cdd5b815ef1b51c227d1b48e37805bdc71118` (runs `49064395933` / `49064395834`), while main CI on the docs-only merge was still in progress at last check. Staging deployment `a9670602-f4c7-4424-8ede-acb9b212d387` and Production deployment `d83fa94c-d976-45d5-ad38-c890d53dfc78` succeeded on `60126cc`. Staging visual review confirms the backdrop remains gone, hero devices now show actual product screens, and APK/browser-install actions appear under the hero CTAs. Ten Production routes including `/app`, `/ehlaqly.apk`, health, login, barber, barbers, terms, privacy and delete-account returned HTTP 200. #356 remains a P0 launch blocker pending genuine provider OAuth acceptance; #368 remains deferred with Subscription V2 OFF.

## The goal

Complete the approved Ehlaqly 2.0 requirements and the owner-approved Smart Home A–F packages without changing the four approved plans, their prices/limits, historical records or existing customer bookings. Work one phase/part and one PR at a time; a feature is not complete until CI, migration (if any), deployment and runtime verification all pass.

## Where things stand

- Signature Premium #401, transparent backdrop #403, product demo #402, installation/SEO #404, and actual hero screens #405 are merged. #405 exact-head and main application CI/WebKit are green; both Railway environments run `60126cc7cd364e1d98adf3ba79e122d4fac9b981` successfully.
- Staging visual QA confirms the phone/laptop mockup blends into the landing background with device shadows preserved. Install actions show APK and browser-install paths. Staging `/`, `/app`, `/ehlaqly.apk`, and `/api/health` returned HTTP 200.
- Ten public Production routes returned HTTP 200: `/`, `/app`, `/ehlaqly.apk`, `/api/health`, `/login`, `/barber`, `/barbers`, `/terms`, `/privacy`, and `/delete-account`. APK response size is 1,342,044 bytes.
- Railway Staging Supabase credential issue was repaired. Synthetic immediate and scheduled deletion, Auth soft-delete, stale-token rejection and cleanup passed. No real provider OAuth re-registration has been completed; #356 remains a P0 blocker.
- #368 remains deferred. Subscription V2 is OFF and pricing/entitlements are unchanged.
- Smart Home A–D, QR and landing hero sequence #397–#405 are completed. Remaining approved work includes Smart Home E/F, documented refactor/security leftovers, Auth provider acceptance, admin requirements and device/accessibility launch checks; see `AI_CONTINUE_PROMPT.md` and `docs/MASTER_EXECUTION_TRACKER.md`.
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

- Smart Home: `docs/BARBER_SMART_HOME_PLAN.md`, `src/components/barber/Dashboard.tsx`, `src/components/barber/smart-home-lib.ts`, `src/components/barber/desk/Desk.tsx`, `src/lib/db.billing.test.ts`, `e2e/smart-home.spec.ts`.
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
- The previously recorded Staging account-deletion cron `Invalid API key` issue is separate from Package C and still needs a fresh log check/configuration review.
- Manual browser walkthrough of the live site was not independently performed in this session; Railway service health and CI's 57 E2E tests passed. Do not claim a manual UI check.

## Next step

1. Finish PR #397: review the exact head, wait for Chromium and WebKit CI, merge only when both pass, then verify deployment and responsive behavior on the live site. Do not claim Safari/manual live verification until performed.
2. Verify merged Package D (#391) migration ledger and staging/production runtime before starting Package E; do not recreate the merged code. Inspect the live `shop_dashboard` function, tickets/chairs assignment fields and existing arrival/start/chat RPCs before changing contracts.
3. Build a complete, truthful barber booking timeline with correct scheduled date/time in `Africa/Cairo`, actual status, assigned barber when the database knows it, and a reliable countdown. Do not invent a booking, staff assignment or image.
4. Show arrival/start/chat actions only when both the booking state and current user's server permissions allow them. Prefer existing guarded RPCs; create a migration only if no suitable existing server contract exists. Add state/permission/empty-state tests and Playwright coverage.
5. Run TypeScript, Vitest, lint, audit, build, migration-order and E2E; update all plan files and this handoff in the same PR. Merge only after exact-head CI is green.
6. After merge, apply any new migration from updated `main`, deploy Staging then Production, and verify SHA/health before starting Package E.
7. Keep Subscription V2 OFF and leave issue #368 deferred until its catalog/checkout and commercial-approval prerequisites are met. Do not change prices or existing subscriptions.
