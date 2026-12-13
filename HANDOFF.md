# HANDOFF

Last updated 2026-12-13 04:45 (Africa/Cairo). Canonical repository: `7amedgaming-dot/ehlaqly`. Start the next session with [AI_CONTINUE_PROMPT.md](AI_CONTINUE_PROMPT.md). Smart Home A–D, QR, and PR #397 are merged and deployed. Production main is `c34f78d`; Railway Staging `dba9f53b` and Production `d731143f` are healthy, and both databases include migration `20261213005200_barber_home_timeline.sql`. Open GitHub issues: #356 (P0 deleted-account isolation/social re-registration; launch blocker) and #368 (Subscription V2 UX blocked by catalog/commercial prerequisites).

## The goal

Complete the approved Ehlaqly 2.0 requirements and the owner-approved Smart Home A–F packages without changing the four approved plans, their prices/limits, historical records or existing customer bookings. Work one phase/part and one PR at a time; a feature is not complete until CI, migration (if any), deployment and runtime verification all pass.

## Where things stand

- Canonical `main`: `9b225cece0dd9a42b48817ecc3a082e559f507cb`; PR #395 merged after CI run `49054148585` passed. Fresh encrypted production backup succeeded in run `49054501712` (artifact `ehlaqly-20261213-0205`); prior isolated restore drill run `49024579829` succeeded. Migration `20261213005200_barber_home_timeline.sql` applied to Staging via workflow `49054490532` and to Production from clean, current `main`. Railway Staging `bb31a108` and Production `97b83433` are SUCCESS/Online on `9b225ce`.
- Smoke checks on both environments returned HTTP 200 for `/api/health`, `/`, `/login`, and `/barber`. Full exact-commit CI passed: static checks (audit, TypeScript, lint, Vitest, build) and E2E.
- Owner approved A–J and L–M (149 tracking items), excluding K. See [the commercial reference](docs/EHLAQLY_COMMERCIAL_RULES.md) for prices, limits, marketing packages, contact, subscription, payment and activation rules. Preserve unresolved commercial decisions and disabled release gates.
- QR PR #393 is merged and included in current production main `9b225ce`; its A4 overflow correction and print E2E are included.
- Smart Home A (#364), B (#384), C (#388) and C security follow-up (#389) are merged. C adds per-person/per-shop module order and visibility, permanent «كل الأقسام», permission-filtered favorite shortcuts, presentation-only simple/full mode, and parent-state synchronization.
- Exact-main CI #49054148585 passed on `9b225ce`; static and E2E jobs are green, including audit, TypeScript, lint, Vitest, production build and Playwright.
- Both C migrations are applied in Staging and Production: `20261212224957_barber_home_modules.sql` and `20261213000100_home_module_helper_search_path.sql`. Both migration ledgers contain them; keep the historical extra unmatched Staging ledger row unchanged.
- Supabase security advisor: `function_search_path_mutable` is 43 in both environments, back to the Production baseline. `home_module_keys()` and `home_module_hide_keys()` cannot be executed by anon/authenticated; `shop_home_modules_set` is authenticated-only; `shop_home_prefs` RLS is enabled.
- Railway Staging deployment `bb31a108` and Production deployment `97b83433` are SUCCESS/Online on main `9b225ce`; no current Railway health issues. CI E2E and HTTP smoke routes passed; no authenticated manual live-shop walkthrough was performed.
- Railway Staging root cause: its service key contained a literal Unicode ellipsis, triggering a ByteString header failure on scheduled deletion. Reset Staging URL, anon key and service key from protected Staging configuration; Production variables untouched. Deployment `dba9f53b` succeeded on `c34f78d`. A synthetic customer with a profile deleted through live `/api/account/delete` (HTTP 200, `{deleted:true}`), then was hard-cleaned. Staging public routes and health return 200; two post-healthy minute intervals (02:44–02:46 UTC) have no invalid-key/ByteString/deletion errors. This does not verify social-provider OAuth re-registration, so #356 remains a release blocker.
- Package D (#395) is complete and deployed: Cairo-time confirmed future timeline, actual booking/arrival statuses, assigned staff where known, and existing permission/state-gated actions. Migration `20261213005200_barber_home_timeline.sql` is present in both databases.
- Subscription V2 PR #360 is merged but V2 remains OFF. Phase 02b-2b-2 and phases 03–12 remain open; no price, plan, entitlement or existing-subscription changes are authorized.
- Open GitHub issues #356 (P0 launch blocker) and #368 (Subscription V2 UX blocked by catalog/commercial prerequisites). Do not bypass either acceptance gate.
- Refactor/security follow-up remains: live proxy/IP behavior, Supabase Auth rate-limit dashboard review, nonce/CSP decision, and final desk/performance checks. Admin Dashboard 3.0 remains behind its documented gates and owner money rules.
- A synthetic due-account lifecycle still needs direct validation before treating the scheduled deletion flow as fully proven. Never expose `SUPABASE_SERVICE_ROLE_KEY`.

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
- Tracking: `AI_CONTINUE_PROMPT.md`, `docs/MASTER_REQUIREMENTS.md`, `docs/REMAINING_EXECUTION_PLAN.md`, `docs/PROGRESS_TRACKER.md`, `docs/IMPLEMENTATION_PLAN.md`, `plan.md`, `HANDOFF.md`.
- V2: `docs/SUBSCRIPTION_V2_PLAN.md`, `docs/SUBSCRIPTION_V2_HANDOFF.md`, `docs/SUBSCRIPTION_V2_TEST_REPORT.md`.
- Release: `AGENTS.md`, `docs/railway.md`, `docs/CLOUD_STAGING_MIGRATIONS.md`, `docs/ROLLBACK_PLAN.md`.

## What changed (this round)

- Completed Smart Home Package D release end-to-end: exact-main CI #49054148585 green; staging migration workflow #49054490532 green; fresh encrypted production backup #49054501712 and previous isolated restore drill #49024579829 verified; production D migration applied from clean current `main`; Railway staging `bb31a108` and production `97b83433` SUCCESS on `9b225ce`; health/home/login/barber returned HTTP 200 in both environments.
- Updated the Desktop clone from `2bcf65c` to current `main` `9b225ce` with a clean fast-forward.
- Added `AI_CONTINUE_PROMPT.md` with current deployment evidence, approved workflow, safety boundaries, active blockers and next milestone. Keep it updated with each milestone.

- Merged #388 with per-person/per-shop home module ordering/visibility, permanent sections route, preserved inaccessible slots, permission-filtered favorites and presentation-only simple/full mode.
- Merged #389 to pin `search_path = public` on the two internal immutable helpers and reassert browser-role revokes.
- Verified exact-head/main CI #49043877988 (825 Vitest, 57 E2E, TypeScript, lint, audit, build).
- Verified both migrations in both database ledgers, helper/setter grants, `shop_home_prefs` RLS and Supabase advisor baseline (43 mutable-search-path findings).
- Verified Railway Staging and Production deployments on main `923c015` are SUCCESS/Online. No price, plan, entitlement, booking, subscription or customer-data mutation was made by this C rollout.

## What failed and why

- No CI or Railway deployment failure remains for main `9b225ce`; the exact main CI, staging migration, backup, database migration and production deployment all succeeded.
- Earlier C locator and mutable-search-path failures were corrected in merged PRs #388/#389. The Supabase advisor count returned to its Production baseline at the time of the C rollout.
- Staging cron credentials are corrected and the two post-deploy intervals are clean; run a safe synthetic due-account lifecycle test before treating scheduled deletion as fully verified.
- No authenticated manual barber-shop walkthrough was performed. Do not claim one; the verified checks were CI E2E, service health and HTTP route smoke checks.

## Next step

1. Treat issue #356 as a release blocker. Audit the merged isolation code from #363, identify any remaining direct-RLS, RPC, retry/race, stale-session and OAuth re-registration gaps, and fix in small PRs with synthetic Staging data only. Do not restore deleted account data, mass-ban/unban users, or test real customer identities. Close the issue only after the owner’s acceptance evidence is complete.
2. Continue approved Smart Home package E, then F, using existing guarded server contracts and real authorized data; keep the commercial rules and subscription gate unchanged.
3. Complete remaining approved refactor and security requirements in `docs/refactor.md` and `docs/MASTER_REQUIREMENTS.md` (including live proxy/IP behavior, Auth rate limits and the nonce/CSP decision) one PR at a time.
4. Keep issue #368 blocked until the new Subscription V2 catalog/lifecycle is complete and commercial prerequisites are explicitly resolved. Gate remains OFF; no price, entitlement or plan activation changes.
5. Continue remaining Admin Dashboard, OAuth branding, native/mobile/device QA and launch checklist only after reviewing their current requirement docs. After each milestone: CI, merge, staging verification, deployment/health check, then update this file and `AI_CONTINUE_PROMPT.md`.
