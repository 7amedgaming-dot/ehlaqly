# HANDOFF

Last updated 2026-12-13 (Africa/Cairo). Canonical repository: `7amedgaming-dot/ehlaqly`. Start the next session with [docs/NEXT_SESSION_PROMPT.md](docs/NEXT_SESSION_PROMPT.md). Current active work is Smart Home Package D on branch `feat/smart-home-package-d`; Package C (`#388` + `#389`) is merged on `main` (`923c015`) with green CI, awaiting Staging -> Production migration and Railway deployment.

## The goal

Complete the approved Ehlaqly 2.0 requirements and the owner-approved Smart Home A–F packages without changing the four approved plans, their prices/limits, historical records or existing customer bookings. Work one phase/part and one PR at a time; a feature is not complete until CI, migration (if any), deployment and runtime verification all pass.

## Where things stand

- Canonical `main` is `923c015` (PR `#389`, push CI `#49043877988` green; latest Uptime `#49045559102` green). Smart Home A (`#364`) and B (`#384`) are merged and deployed to both Railway environments (Staging `fe37caff-a626-4b27-a516-3c6a48653578`, Production `171921a3-6f9d-4a73-874e-d7e772fc15e5`, both on `08feb838`).
- Smart Home C (`#388` and search_path follow-up `#389`) is merged on `main` (`923c015`) with green CI. Its two migrations (`20261212224957_barber_home_modules.sql`, `20261213000100_home_module_helper_search_path.sql`) are not yet applied to Staging/Production and Railway has not yet deployed Package C.
- Smart Home D is implemented on `feat/smart-home-package-d`. It adds Africa/Cairo date/time and countdown formatting, real booking/arrival statuses, assigned staff (`chair_id`/`barber`), and strictly permission- and state-gated existing actions (`shop_arrived`, `shop_start_next`, `shop_call_simple`, `openBookingChat`) on the Smart Home next-customer card and full timeline. Migration: `20261213005200_barber_home_timeline.sql` (backward-compatible extension of `shop_dashboard`, with fallback enrichment from loaded desk state).
- Pending migrations after Package D merges: `20261212224957_barber_home_modules.sql`, `20261213000100_home_module_helper_search_path.sql`, and `20261213005200_barber_home_timeline.sql`. Staging retains one historical unmatched ledger entry; do not delete it without reconciliation.
- Latest encrypted backup workflow `#49024579829` succeeded and has an artifact. The documented isolated restore drill was completed on 2026-12-08 (see [rollback plan](docs/ROLLBACK_PLAN.md)). Preserve the backup key outside GitHub and never expose it.
- Subscription V2 PR `#360` is merged. V2 remains OFF; phase `02b-2b-2` and phases `03–12` remain open. No price or subscription activation change is authorized by this work.
- GitHub issue `#368` is the only open issue. Its own instructions defer its UI work until the new Subscription V2 catalog/checkout is ready and commercial terms are approved. Do not bypass that dependency.
- Refactor is closed at code level (62/64). Supabase Auth rate-limit dashboard review still needs an account with access; nonce CSP is deliberately deferred. Admin Dashboard 3.0 remains behind its A3.1 gate and the owner's money rules.
- Pre-existing staging-only issue: `account_deletions_due` logs `Invalid API key`; the same error existed before Smart Home B and is not present in Production. Fix staging `SUPABASE_SERVICE_ROLE_KEY` before relying on staging deletion-flow tests.

## Waiting on another phase

| Requirement / item | Waits for |
| --- | --- |
| Issue #368 (door QR / subscription UI follow-up) | Subscription V2 catalog and checkout ready, then explicit owner approval of commercial terms. |
| Subscription V2 phase 02b-2b-2 and phases 03–12 | Prior V2 groundwork; keep gate OFF and prices/subscriptions unchanged until release gates are met. |
| R9.5 | Owner-managed Google and Supabase settings. |
| R26.3 | Owner enrollment and activation of admin MFA. |
| R27.8, R28.2, R30.1, R31.2 | Staging acceptance, test-data cleanup approval, backup/restore and rollback readiness, and owner release approval. |
| Refactor part 6 Auth limits / CSP | Dashboard access for Auth limits; nonce CSP remains intentionally deferred pending a future need. |
| Admin Dashboard 3.0 A3.1–A3.11 | A3.1 evidence, A3.3 before A3.4, and owner money rules for A3.6/A3.7. |

## Files involved

- Smart Home D: `supabase/migrations/20261213005200_barber_home_timeline.sql`, `src/lib/database-types.manifest.json`, `src/components/barber/smart-home-lib.ts`, `src/components/barber/smart-home-lib.test.ts`, `src/components/barber/Dashboard.tsx`, `src/components/barber/SmartHome.module.css`, `src/components/barber/desk/Desk.tsx`, `src/lib/i18n-en.ts`, `src/lib/db.billing.test.ts`, `e2e/smart-home.spec.ts`.
- Tracking: `docs/BARBER_SMART_HOME_PLAN.md`, `docs/REMAINING_EXECUTION_PLAN.md`, `docs/PROGRESS_TRACKER.md`, `PROJECT_COMPLETION_HANDOFF.md`, `docs/NEXT_SESSION_PROMPT.md`, `HANDOFF.md`.

## What changed (this round)

- Extended `shop_dashboard(uuid)` in `20261213005200_barber_home_timeline.sql` to return `chair_id`, `barber`, `group_id`, `arrival`, `late_min`, and `can_chat` on `upcoming` items (up to 20 items for the full Cairo day), keeping `require_staff(p_shop)`, `set search_path = public`, and `authenticated`-only grants.
- Added pure helpers in `smart-home-lib.ts` for Africa/Cairo schedule formatting, countdown formatting, real booking/arrival status badges, strict state+permission action gating (`homeBookingActions`), and non-fabricating fallback enrichment from already-loaded desk state (`enrichHomeAppointments`).
- Updated `Dashboard.tsx`, `Desk.tsx`, `SmartHome.module.css`, and `i18n-en.ts` so the next-customer card and timeline show scheduled date/time, real status, arrival state, assigned staff, countdown, and only permitted existing arrival/start/call/chat actions.
- Added unit tests (`smart-home-lib.test.ts`), PGlite DB/ACL test (`db.billing.test.ts`), and Playwright E2E coverage (`e2e/smart-home.spec.ts`), and refreshed all handoff and tracking MD files.

## What failed and why

- No unresolved code failure. Local DB migration and Railway deployment cannot be run from this workspace because Supabase DB credentials and Railway CLI auth are not present here; they must be executed from an authorized checkout with `.env.local` after PR CI passes and merges.
- Staging cron `account_deletions_due` still has the pre-existing `Invalid API key` issue (unrelated to Smart Home C/D; Production unaffected).

## Next step

1. Wait for green exact-head GitHub CI on the Smart Home Package D PR, then squash-merge and delete `feat/smart-home-package-d`.
2. From an authorized up-to-date `main` checkout with `.env.local`, apply the 3 pending Smart Home C+D migrations (`20261212224957`, `20261213000100`, `20261213005200`) to **Staging first** (`node scripts/db-migrate.cjs --staging` + `--check`), deploy Staging on Railway, and verify C+D flows live.
3. After staging acceptance and fresh backup check, apply the same 3 migrations to **Production**, deploy Production on Railway, smoke-test `https://ehlaqly.com`, and mark Packages C and D complete.
4. Continue Smart Home Package E (growth/insights from real authorized data) and Package F (cross-plan/role/responsive/a11y QA), then Subscription V2 (gate OFF) and Admin Dashboard 3.0.
