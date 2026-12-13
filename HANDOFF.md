# HANDOFF

Last verified 2026-12-13 14:40 (Africa/Cairo). Canonical repository: `7amedgaming-dot/ehlaqly`. Continue from [AI_CONTINUE_PROMPT.md](AI_CONTINUE_PROMPT.md) and [MASTER_EXECUTION_TRACKER.md](docs/MASTER_EXECUTION_TRACKER.md). Main is `adc993310b22a598a12e6a914ca3fa3c4f3d1390`; CI run `49109904812` is green. This is a docs-only commit after application release `60126cc7cd364e1d98adf3ba79e122d4fac9b981`, which remains the live app SHA in both Railway environments. Railway Staging and Production are Online with one running replica each, zero reported issues/failures, and no pending changes. Deployment of docs-only `adc9933` was skipped on Staging; no app code changed after `60126cc`. Both Supabase custom ledgers include all 223 repository migrations through `20261213005200_barber_home_timeline.sql`; Staging also retains one historical duplicate entry `20261212000357_booking_reminders_chat_arrival.sql` absent from the repository, which must not be deleted. The requested transparent hero and actual product screens are live; public smoke from `60126cc` previously returned 200 on ten routes. Smart Home D is merged, migrated, deployed and verified. #356 remains a P0 launch blocker pending genuine provider OAuth acceptance; #368 remains deferred with Subscription V2 OFF. Full project launch readiness is not certified.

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
- The previously recorded Staging account-deletion cron `Invalid API key` was repaired by replacing the malformed Staging configuration. Synthetic scheduled deletion and cleanup passed; the fresh Railway health check reports no service issues. This does not replace the genuine-provider acceptance still required by #356.
- Manual browser walkthrough of the live site was not independently performed in this session; Railway service health and CI's 57 E2E tests passed. Do not claim a manual UI check.

## Next step

1. Start Smart Home E from the approved scope in `docs/BARBER_SMART_HOME_PLAN.md`: inspect existing authorized QR/referral, marketing, reports and recommendation data contracts; identify one useful, truthful slice that reuses them without hardcoded business rules.
2. Add tests for empty/partial data, permissions, accurate Cairo periods and real metrics. Local `npm ci` failed on a network reset this turn; retry dependency installation when connectivity is available, then run the repo checks.
3. Update all owner-required trackers and handoffs in that same phase PR. Merge only after exact-head CI and browser checks pass; migrate only if needed and deploy Staging before Production.
4. Smart Home F is the cross-plan/role and release acceptance pass; do not claim full launch readiness until its criteria and the other P0/owner gates are verified.
5. Issue #356 remains a launch blocker until genuine social-provider re-registration is proved with a dedicated Staging test identity. The owner requested that an account be created but has none; do not fabricate identity details, use a real customer, or accept third-party terms. Explain the owner-controlled provider-login step when other work is ready.
6. Keep Subscription V2 OFF and leave issue #368 deferred until its catalog/checkout and commercial-approval prerequisites are met. Do not change prices or existing subscriptions.
