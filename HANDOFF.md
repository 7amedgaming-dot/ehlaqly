# HANDOFF

Last updated 2026-12-13 (Africa/Cairo). Canonical repository: `7amedgaming-dot/ehlaqly`. Start the next session with [docs/NEXT_SESSION_PROMPT.md](docs/NEXT_SESSION_PROMPT.md). Landing booking journey PR #397 is merged and deployed at `c34f78d63cfaa83d316caf5af86187f4f34ac116`; live visual verification found overlapping customer panels. Fix PR #398 is open. Do not mark the feature complete until CI passes, staging confirms one active customer screen at a time, and the corrected commit is verified in production. Smart Home A–C are merged and deployed; Smart Home Package D PR #391 is merged (ef8e6ae); database migration and deployment verification remain open. QR PR #393 is merged (d92f62d). The only open GitHub issue is `#368` and it remains blocked by its own prerequisites.

## The goal

Complete the approved Ehlaqly 2.0 requirements and the owner-approved Smart Home A–F packages without changing the four approved plans, their prices/limits, historical records or existing customer bookings. Work one phase/part and one PR at a time; a feature is not complete until CI, migration (if any), deployment and runtime verification all pass.

## Where things stand

- LP-05 follow-up: #401 foundation merged after green CI and WebKit. Branch feat/landing-product-demo implements eight read-only shared product views with synthetic fixtures, lazy-loaded on demand; plan comparison uses server feature lists. No customer records or commercial activation. Existing screenshot files contain names/identifiers and are not published. Hero unchanged. New CI, visual QA and deployment pending.

- Owner requested Landing Page 2.0 Signature Premium. Branch feat/landing-signature-premium: initial responsive shell, new hero copy with unchanged HeroBookingAnimation, two audiences, 12-card Bento, journey switch, active public plans, marketing enquiry entry, install/FAQ and expanded footer. See [LP plan](docs/LANDING_PAGE_V2_PLAN.md) for phase-level partial/pending status. No DB change, no release gate change; real screenshots/demo and verified downloads still pending. CI, visual QA and deployment not yet verified. Coordinate with #396/#400 before merge.

- Landing booking journey: PR #397 added the 15-second CSS 3D phone/laptop flow and is merged/deployed. PR #398 (`fix/landing-hero-screen-overlap`) replaces CSS-timed overlapping phone panels with a single visible state scheduled only while in view, plus a regression test for each booking stage. Staging and production need redeployment after PR #398 passes CI; inspect a real live animation frame before closing. No database changes. WebKit CI covers Safari's rendering engine; native Safari is unavailable in this environment.

- Canonical `main` at this checkpoint: `c34f78d63cfaa83d316caf5af86187f4f34ac116`; PR #398 is the active visual hotfix. #393 staging deployment f8ce42ec succeeded; production still on 923c015. Both database ledgers lack the merged D migration 20261213005200; use the approved main-only migration workflow, not a direct SQL bypass.
- D follow-up on this branch: include real confirmed future appointments beyond the day-limited dashboard preview using already-loaded accepted rows; dedupe by ticket, ignore invalid/non-booked entries, preserve permission gates, no new RPC or migration. Unit and E2E coverage added; CI pending.
- Owner approved A–J and L–M (149 tracking items), excluding K. See [the commercial reference](docs/EHLAQLY_COMMERCIAL_RULES.md) for prices, limits, marketing packages, contact, subscription, payment and activation rules. Preserve unresolved commercial decisions and disabled release gates.
- QR PR #393 merged after exact-head CI 49050733676 passed all static, E2E and check jobs. The earlier A4 footer overflow was fixed by reducing poster logo, QR and spacing; tests unchanged. Staging build f8ce42ec-d523-4561-9018-700bc1bf76e4 is in progress; production deployment is not verified.
- Smart Home A (#364), B (#384), C (#388) and C security follow-up (#389) are merged. C adds per-person/per-shop module order and visibility, permanent «كل الأقسام», permission-filtered favorite shortcuts, presentation-only simple/full mode, and parent-state synchronization.
- Main CI #49043877988 passed on the current main SHA: 87 Vitest files / 825 tests, 57 Playwright E2E tests, TypeScript, lint, npm audit and production build. The earlier strict-mode Playwright locator failure was fixed before merge.
- Both C migrations are applied in Staging and Production: `20261212224957_barber_home_modules.sql` and `20261213000100_home_module_helper_search_path.sql`. Both migration ledgers contain them; keep the historical extra unmatched Staging ledger row unchanged.
- Supabase security advisor: `function_search_path_mutable` is 43 in both environments, back to the Production baseline. `home_module_keys()` and `home_module_hide_keys()` cannot be executed by anon/authenticated; `shop_home_modules_set` is authenticated-only; `shop_home_prefs` RLS is enabled.
- Railway Staging deployment `e3132460-bdbb-431b-8d65-ea4dfb053158` and Production deployment `677086be-7a36-42ba-8921-8263cdf0a655` are SUCCESS/Online on main `923c015`; no pending Railway work or service warnings. Manual live browser walkthrough was not separately available in this session; CI E2E and Railway service health are verified.
- Package D is implemented in PR `#391` (`feat/smart-home-package-d`, migration `20261213005200_barber_home_timeline.sql`): full booking timeline/countdown in Africa/Cairo time, real booking/arrival statuses, assigned staff (`chair_id`/`barber`), and strictly permission- and state-gated `shop_arrived`, `shop_start_next`, `shop_call_simple`, and `openBookingChat` actions, with unit, PGlite DB/ACL, and Playwright E2E coverage. Keep unchecked until CI, merge, Staging -> Production migration and Railway deployment pass.
- Subscription V2 PR #360 is merged but V2 remains OFF. Phase 02b-2b-2 and phases 03–12 remain open; no price, plan, entitlement or existing-subscription changes are authorized.
- GitHub issue #368 is the only open issue. Its own instructions explicitly defer the subscription UX until the new V2 catalog/checkout is ready and commercial terms are approved. Do not bypass this dependency.
- Refactor is closed at code level. Supabase Auth rate-limit dashboard review still needs an account with access; nonce CSP is deliberately deferred. Admin Dashboard 3.0 remains behind its A3.1/refactor gate and the owner's money rules.
- Staging has a previously recorded `account_deletions_due` cron `Invalid API key` issue. Recheck it before relying on staging account-deletion tests; do not expose `SUPABASE_SERVICE_ROLE_KEY`.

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
- LP-07/08/10 follow-up: owner requested distinct APK and home-screen shortcut actions below the hero CTAs, device-aware guidance, Android download QR, configured social links, and root SEO metadata. Reconciled with current main after #402; exact-head CI and deployment pending. See docs/LANDING_PAGE_V2_PLAN.md.
