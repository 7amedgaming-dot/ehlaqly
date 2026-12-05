# HANDOFF

Where the work stands, for the next person or AI session. **Read it first; update it at least once every hour of work and at the end of every session** (rules in [AGENTS.md §0](AGENTS.md)).

Last updated 2026-12-05 (night). Every code requirement is merged and live: #222 (migrations 314 – 317) and #223 (audit fixes, migration 318) are merged, migrations applied, Railway deployed, public pages 200.
- #223 came from a full project check. Migration 318 removed the table grants Supabase's default privileges gave `anon` / `authenticated` on every table (RLS was the only wall). Only the reads the app makes are granted back: `review_suggestions` and `service_catalog`; own-row `profiles`, `notifications` and `user_settings`; and `push_tokens`. New tables start closed, and every trigger function is revoked. The DB tests now copy Supabase's default privileges. Also in #223: banner links can't be `//host`, `/api/push/flush` throttles the whole run, and tsc fails on unused code.
- GitHub branches cleaned 2026-12-05: only `main` is left. The 7 deleted branches whose work was not merged are kept as local `backup/<name>` branches in `S:\Repos\ehlaqly` (not pushed). Every new change starts its own branch (AGENTS.md §2).
- Not checked by hand after #223: reading the profile, notifications and push with a real signed-in account (covered by DB tests and RLS).

**Railway needs a click after every merge:** it shows «Deploy this commit from an external contributor?»; open the service's Deployments in the browser and press Deploy, then wait for «Deployment successful». If it then sits on «Waiting for CI» after GitHub CI is green (the `vercel` and `claude` check suites never finish), press Ctrl+K → «Deploy latest commit».

**Owner decision needed:** branch protection and required checks on `main` (SECURITY_AUDIT remaining item 5) is a GitHub setting; nothing was changed.

## The goal

Finish the owner's master plan (15 phases, 220 requirements in [`docs/MASTER_REQUIREMENTS.md`](docs/MASTER_REQUIREMENTS.md)) to production standard, so احلقلي can launch and be sold to barber shops:
- every requirement built in the database first (SQL functions + RLS), then the UI;
- tested (DB tests in `src/lib/db.billing.test.ts`, browser checks in `e2e/`), with CI green;
- one PR at a time from `main`, migrations applied to the live DB right after each merge;
- staging, backups and the rollback plan come last, after everything else.

## Where things stand

- Register (rows `R…` in the master register, counted 2026-12-05 after #223): **214 done, 4 to do, 1 blocked** (R26.3, waits for the owner), 1 deferred (R30.1); 220 rows. The 4 left are R9.5 (owner's Google / Supabase settings) and the release items that come last: R27.8, R28.2, R31.2. R30.1 is deferred by the owner.
- Migration 308 (R25.3) was confirmed in the production ledger. PR #217 covers optional services and arrival selection; PR #218 covers daily booking references.
- Owner decision 2026-12-05: **no paid Supabase for now, so no backups** (R30.1 deferred, B-02 in `docs/IMPLEMENTATION_PLAN.md`). Don't plan work on it until the owner says so.

| Phase | State | Left |
|---|---|---|
| 01 – 04, 06, 07, 09 – 14 | ✅ done | — |
| 05 Auth and onboarding | 16 / 17 | R9.5: the owner's Google Cloud / Supabase settings |
| 08 Shop system and roles | 15 / 16 | R26.3 (owner turns 2FA on) |
| 15 Admin, security, release | 20 / 24 | last: R28.2, R27.8, R31.2; R30.1 deferred by the owner |

Owner items NEW-01 – NEW-08 are tracked in the register; NEW-09 (Paymob) is deferred by the owner.

## Waiting on another phase

Skipped on purpose; finish each one as soon as the thing it waits for is done (rule in [AGENTS.md §0](AGENTS.md)).

| Requirement | Phase | Waits for | Why |
|---|---|---|---|
| R9.5 Google sign-in name and logo, own auth domain | 05 | the owner | settings in Google Cloud and Supabase, not code |
| R26.3 admin 2FA required | 15 | the owner | built; the owner enrolls an authenticator and turns it on |
| R30.1 backups and tested restore | 15 | the owner | deferred by the owner on 2026-12-05: no paid Supabase for now |

## Files involved

- Plan: `docs/MASTER_REQUIREMENTS.md` (source of truth), `docs/REMAINING_EXECUTION_PLAN.md`, `docs/PROGRESS_TRACKER.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/SECURITY_AUDIT.md`.
- Rules for agents: `AGENTS.md`, `CLAUDE.md`.
- Database: `supabase/migrations/` (main ends at `20261212000308_shop_plan_overrides.sql`; branch adds `20261212000309_optional_customer_booking_services.sql`); find a function's live version with `node scripts/db-map.cjs NAME`.
- Phase 15 admin: `src/app/admin`, `src/components/AdminDashboard.tsx`, `AdminFlags.tsx`, `MaintenanceBanner.tsx`.
- Shop roles (R26.1): `20261212000140_shop_roles_audit_log.sql`, `src/lib/shop-roles.ts`.

## What changed (this round)

- R13.5 price per worker (migration 313): `shop_worker_prices` (owner sets a barber's own price per service in the barber's profile); `svc_price_for(shop, key, chair)` is used by `book`, `shop_add_walk_in`, `shop_desk_book`, `shop_choose_arrival_services`, `pos_sell` (one worker on a line; a shared line keeps the shop price). The shop page and POS show it. A booking keeps the price it was made at. Not changed: the loyalty gift cap and listings use the shop price.
- R26.1 custom shop role (migration 312): the owner names a role and picks its permissions (never the owner-only ones); a team member holds it with `chairs.role = 'custom'` + `custom_role_id` (FK on `(shop_id, custom_role_id)`, so only its own shop's roles). `shop_role` gives `custom:<id>`; `shop_role_perms` (now stable, revoked from browser roles) reads the list, so every `require_shop_perm` check follows it. Manager-only checks (`free_hand`, invoice edits / returns) stay closed to it. UI «أدوار مخصصة» in the team panel. The «slot_full» test now books tomorrow 1 PM Cairo (now + 3 hours failed at night).
- R10.1/R10.3/R10.4: the customer calendar shows available, full and unavailable start times and offers the next available day. Booking and calendar share the same Cairo opening hours, breaks, chair availability and overlap checks.
- NEW-04 D: customer bookings receive one 1–999 reference per group in Cairo date order for the shop or branch. Open references carry over as occupied. The existing queue turn and UUID lookup continue to serve their original uses.
- R9.10: `book` accepts an empty selection and uses the longest member's reserved time for appointment capacity, including the 30-minute default for a skipped member. The shop form and ticket show a deferred price. The requests desk records the chosen service at arrival and leaves payment recording to invoicing. Database tests cover queues, appointments, mixed groups, access and reporting.
- #199 – #213 (2026-12-04): PWA live pages out of offline storage (R29.2), support tickets (R25.8), admin reports and exports (R25.2), identity-code hardening and private recovery (R27.4 part), invoice copies without coupons (NEW-08), admin booking/customer lookup and lazy tabs (R25.1, R29.1 part), desk booking retries (R27.7), referral review (R21.10), custom platform roles (R26.2), coupon campaigns (R21.9), read-only support sessions (R25.5), CI browser workflows and booking draft (NEW-03, R31.1 part), invoice source labels (NEW-08 C), scheduled bilingual notices (R25.7, migration 266).
- #214 (R25.3 part 1): `shops.admin_hidden` and `shops.admin_suspended` are separate from approval and the plan; `admin_shop_set_control` (suspend / restore need a 3 – 180 character reason) logs to `shop_moderation_actions` + `platform_audit_log`; `admin_shop_edit_identity` edits name / area; hidden or suspended shops drop out of `shops_read`, `nearby_shops`, `shop_public`, `shop_slots`, `shop_queue_state`, and the owner sees the reason `held`. Reviewed before merge: every redefined function started from its live version. Not changed: `shop_estimate` still answers for a hidden shop (only a wait estimate, no booking possible).
- R25.3 part 2 (2026-12-05): `admin_shop_set_plan` (plan for the running period, no invoice, needs a reason; refused for a branch, a waiting paid change, or too many workers) and `admin_shop_set_limits` (own staff / chair / monthly limits, empty = the plan's) on `plans.edit`. Overrides live in `shop_plan_overrides` and are applied by `plan_for_shop` inside `shop_plan`, `ticket_limit`, `effective_subscription`, `check_scheduled_staff`, `require_downgrade_staff_limit`, `my_shops`, `admin_shops`. History in `shop_plan_admin_changes` + the platform audit log. UI «الباقة والحدود» (`ShopPlanForm` in `AdminDashboard.tsx`). Decision B-03.
- The main checkout's `node_modules` was behind `package.json` (no `@playwright/test`), so the local build failed; `npm install` in `S:\Repos\ehlaqly` fixed it. Run it after pulling many commits.
- 2026-12-05: this file rewritten (it still pointed at R25.4 / migration 257); AGENTS.md §0 now asks for an update every hour of work.

## What failed and why

- This Windows session could read GitHub through the connector. DNS failed for GitHub from Git, for the npm registry and for the Supabase pooler. The local checkout was reconstructed from the GitHub compare response and validated against the changed blob IDs. Local dependencies were missing `@playwright/test`. Use GitHub CI for the full installed checks and a network-capable checkout for the production migration ledger.
- **Stacked phase PRs conflicted** (phases 02 / 03 on top of 01 while phase 12 went to `main`; two migrations collided). **Rule:** one PR at a time, from `main`, merged before the next starts.
- **Two sessions did the same work** on 2026-12-03 (R10.6 / R10.10, #171 closed). **Rule:** check open PRs and remote branches before starting a part.
- **HANDOFF went stale**: it was only updated at the end of sessions, and sessions stopped without it. **Rule now:** update it every hour of work (AGENTS.md §0).
- Signed-in screens are mostly covered by tests, not a browser: R11.8 auto close, chair states, plan invoice page, admin refund form, branch screens, bar pins, self-delete, ready lists, sign-up steps. Open `/barber` as a seed owner (`0159999xxxx`, password in `.env.local`) to look.

## Next step

1. Merge the R13.5 price-per-worker PR when CI is green, apply migration 313, press Deploy on Railway, then check the team panel (R26.1) and a barber's «أسعار خاصة» as a seed owner.
2. Check the R25.3 admin screens in an isolated browser fixture (hide / show, suspend / restore, edit name / area, «الباقة والحدود»).
3. R13.5 rest: service options and bundles.
4. R25.6 rest: areas, banners, policy versions with re-consent.
5. R27.4 and `docs/SECURITY_AUDIT.md` remaining items 1 – 5 (OTP replay tests, no account enumeration on phone sign-up / linking, RLS least-privilege matrix, upload checks, branch protection).
6. R29.1 performance on the other screens; R31.1 per-plan browser and money tests.
7. Last, before launch: R28.2 remove seed / test data, R27.8 staging, R31.2 release gate with the owner's yes. R30.1 backups + restore drill only when the owner moves Supabase to a paid plan.
