# Implementation plan

How to build the master plan (see [`MASTER_REQUIREMENTS.md`](MASTER_REQUIREMENTS.md)) in the order of the plan's «القسم الرابع», on this codebase.

> **Staging is the very last item of every plan** (owner's decision, 2026-12-02): a staging environment, backups with a tested restore, and the rollback plan come after all the other work, right before launch. The ordinary development workflow is documented in `AGENTS.md`.
> **Scope of this 2026-12-02 review:** documentation on a separate branch for review only. This review authorizes no merge, deployment, migration or production database changes.
Status on 2026-12-02 at `093e94c`: **138/220 Done, 82 to do**. Phases 09 and 10 are complete in the register. Phase 11 is in progress (5/10) after catalog and stock changes in `4214c16` costing and counting in #138 (`1493b42`), and catalog variants in `bba469a`. #142 merged with R18.6/R18.7 after its author resolved the initial conflict and integrated CI passed. Continue the remaining stock and supplier work and coordinate cross-branch inventory with Phase 12. [Tracker](PROGRESS_TRACKER.md) · [Remaining checklist](REMAINING_EXECUTION_PLAN.md) · [Deployment evidence](DEPLOYMENT_REPORT.md).

## Gate 0: what must happen before any feature phase

1. ✅ **The feature freeze** (C-00): lifted for this plan by #105 (merged 2026-12-01, approved by Maher). Work outside the plan still follows `AGENTS.md` §0.
2. ✅ **Conflicts C-01 … C-16**: the owner's instruction in #105 is "the plan wins" for every conflict («نفذ كل اللي في ملف ال md»). C-09 has a narrower owner decision. See "Decisions" below.
3. ✅ **Critical security fixes S-01 and S-02** are merged and tested (#101), with S-03 (#101, #106) and S-04 (#102).
4. ⏭️ **A staging environment** (S-05): moved to the very end (owner's decision, 2026-12-02). The phases go on without it, on the one database, which holds only the team's and testers' data (the app is not launched). Each money change still comes as a new migration with DB tests. Staging is step 9, before launch.
5. ⏭️ **A backup and restore check**: with staging, in step 9.

## Rules for every phase

These come from `CLAUDE.md`, `AGENTS.md` and the plan.

- Straight to `main`, one phase or less per commit (owner's decision, 2026-12-02: no PRs). Railway deploys every push, so run `tsc`, `vitest`, `next build` and `node scripts/migration-order.cjs check origin/main` first, then apply the migrations from an up-to-date `main`.
- Business rules go in SQL migrations made with `node scripts/new-migration.cjs`. Before changing a function, copy its live version: `node scripts/db-map.cjs NAME`.
- Apply production migrations only as part of an authorized release from the exact current `main` revision.
- Keep plan keys, subscription ids and historical invoices. Rename; don't re-key.
- Prices and limits live only in the `plans` table and admin settings. Never in UI code.
- Each phase needs DB tests in `src/lib/db.billing.test.ts`, plus `tsc`, `vitest` and `next build` green.
- After each phase, run the plan's «القسم الثالث» independent review. Add a table: Requirement | Implemented | Tested | Result | Evidence | Remaining Issues.
- Write the docs the plan lists in the phase that first needs them. For example, `SECURITY_AUDIT.md` with S-01, `PERMISSIONS_MATRIX.md` in phase 02, and `ROLLBACK_PLAN.md` before the first risky migration.

## Order of work (the plan's «القسم الرابع»)

| Step | Content | Phases (prompts) | Depends on | Status (2026-12-02) |
|---|---|---|---|---|
| 1 | Audit, security, critical fixes | — | — | ✅ Audit; S-01 … S-04 fixed. Backups and staging moved to step 9 |
| 2 | Infrastructure, auth, DB, permissions, plans | 02, 05 (auth part), 08 (roles part) | Gate 0; C-02, C-03, C-09 | Plans and System tier merged (#111); phone-only sign-up (#110); terms consent (#122). Roles merged (#126) |
| 3 | Identity, design, navigation, More, dashboard | 01, 02 (nav), 03, 04 | Step 2 | Navigation per plan (#112), «المزيد» (#121), logo (#123) merged. Dashboard (#124) and devices/export (#129) merged. Design tokens, sidebar not started |
| 4 | Bookings, queue, chairs | 06, 07 | Step 2 (limits) | Mostly merged (#108, #113 – #119). Left: drag and drop, auto close, filters by service / barber |
| 5 | Money, admin system, invoices, staff, stock | 08, 09, 10, 11 | Steps 2 and 4 | 08 is partial (#126 and #132 changes on main). 09 and 10 complete in the register. 11 in progress (5/10), including R18.8 via #138 and R18.6/R18.7 via #142 |
| 6 | Subscriptions, payment, branches, referrals, promo codes | 12, 13 | Step 2; C-04 … C-08, C-15 | 13 partly implemented (#128 merged); 12 has 4/14 requirements recorded Done |
| 7 | Customer app and admin | 14, 15 (admin part) | Steps 2–6 | 3 tabs merged (#108). Search and reviews merged (#127, #134). FAQ bot not started |
| 8 | Independent review, security, performance, tests, rollback plan | 15 | Everything | Security audit merged (#131). [#140](https://github.com/mediazone2025-web/ehlaqly/pull/140) proposes platform roles, MFA and audit logging. Resolve its migration timestamp collision and verify integrated checks. #143 depends on #140 and advances feature flags/maintenance (R25.6) |
| 9 | **Staging, backups, launch** (last) | S-05, R27.8, R30.1, R31.2 | Everything | ⬜ A Railway staging service and a separate Supabase project with test data only; daily backups and a tested restore; the rollback plan; then launch with the owner's yes. Needs the owner's accounts |

## Phase by phase: what is new versus what exists

The size is a rough count of requirements still Pending or Blocked in the register.

| Phase | Name | Mostly exists | Mostly new | Size |
|---|---|---|---|---|
| 01 | Design and identity | dark mode, text size, logo, home visits off | header change, design tokens, full English, layout audit | M |
| 02 | Navigation and plan entitlements | tier checks in each RPC, admin price editor | 4 plans, System tier, worker / chair limits, central entitlements, per-plan navigation, sidebar | L |
| 03 | Home and dashboard | reports, setup steps, polling | previous-period comparison, per-user cards, home banner for subscription end | M |
| 04 | More and settings | shop editor, share, phone / e-mail change, prefs sync | search in More, shop logo, devices list, data export, help menu | M |
| 05 | Auth and onboarding | phone / Google / e-mail, OTP, auto-approve | admin refuse with reason, holidays, Excel import, policy consent | M |
| 06 | Bookings | groups, appointments, capacity, counting | propose a new time, late grace, calendar, 10-min limit for appointments, 80 / 90 / 100 % | M |
| 07 | Queue and chairs | queue, walk-ins, chair status, customer view | chair limits, drag and drop, wait limit, auto close; remove TV screen (C-12) | M |
| 08 | Shop system and roles | shifts, customers, loyalty (every 10th visit) | roles (manager, cashier, accountant), audit log, CRM tags and merge, global search | L |
| 09 | POS, invoices, accounts ✅ | sale, void, money accounts, ledger, P&L, CSV | split payment, credit (آجل) and debts, returns, edit with history, PDF, 58 / 80 mm, barcode | done |
| 10 | Staff and payroll ✅ | salary + commission %, advances, bonuses, payouts | pay types and cycles, attendance rules, leave, payslip PDF, worker self-service | done |
| 11 | Stock and suppliers | Pack-aware stock entries, damage/loss, item variants, weighted average, valuation, owner-approved counts, purchase orders, receipts, returns and supplier statements | Expiry, warehouses, labels and reporting, branch pricing and transfers | 5 pending |
| 12 | Subscriptions and branches | manual payment with proof, admin confirm, coupons | 7-day temporary activation, 7-day grace, upgrade / downgrade, bank transfer, branch billing | XL |
| 13 | Referrals and promo codes | QR referrals, shop referrals, % coupons | new reward rules (C-04, C-05), one-use codes, amount / free-period codes, campaigns | L |
| 14 | Customer, reviews, FAQ | nearby, shop page, booking, reviews, favourites | 3 tabs, phone-only sign-in (C-09), no reply (C-13), FAQ bot | L |
| 15 | Admin, security, performance, release | admin pages, RLS, headers, rate limits | platform roles, 2FA, audit log, feature flags, tickets, E2E tests (staging: step 9, last) | XL |

## Data migrations that need a backup and a rollback plan first

Each is a separate change with DB tests (staging comes at the end, step 9; until then the database holds only test data):

1. ~~Plans re-price and rename (C-02), and the new System row (C-03).~~ Done in #111 without a re-price: keys kept, names changed, prices were already the plan's, the System row added.
2. Trial / launch-offer change for current shops (C-06).
3. Referral credits conversion (C-04), if the owner chooses to convert.
4. Coupon rule change (C-05b), for shared codes already in use.
5. Subscription states for temporary activation and the 7-day grace (C-07, C-08).

## Decisions

#105 (merged 2026-12-01, approved by Maher) lifts the freeze for this plan and sets "the plan wins" for every conflict. Narrower owner decisions are noted per row.

| # | Decision | State | Date |
|---|---|---|---|
| C-00 | Freeze lifted for the master plan, one phase per PR, in the plan's order | Done (#105) | 2026-12-01 |
| C-01 | Plan: home visits off everywhere; history kept | Done 2026-11-30; leftovers R4.4 still Pending | 2026-11-30 |
| C-02 | Plan: four plans; keys `start` / `pro` / `chain` kept and renamed | Done (#111) | 2026-12-01 |
| C-03 | Plan: new «System» tier, EGP 150, hidden from customers | Done (#111) | 2026-12-01 |
| C-04 | Plan: 10 finished first services = 1 free month | Merged #128 (verify live migration status) | 2026-12-01 |
| C-05 | Plan: shop invite rewards the inviter only | Merged #128 (verify live migration status) | 2026-12-01 |
| C-05b | Plan: promo codes one use in total, must expire | Merged #128 (verify live migration status) | 2026-12-01 |
| C-06 | Plan: date-based launch offer | Not started (phase 12) | 2026-12-01 |
| C-07 | Plan: 7-day temporary activation on proof | Not started (phase 12) | 2026-12-01 |
| C-08 | Plan: 7-day grace after a paid period | Not started (phase 12) | 2026-12-01 |
| C-09 | Owner: new customer accounts by phone only; Google still signs in existing accounts and can be linked; «دخول سريع» stays | Done (#110) | 2026-12-01 |
| C-10 | Plan: customer tabs الرئيسية · حجوزاتي · حسابي | Done (#108) | 2026-12-01 |
| C-11 | Plan: barber self-delete with confirmation and a recovery period | Not started (R8.12) | 2026-12-01 |
| C-12 | Plan: no external queue screen | Done (#104) | 2026-12-01 |
| C-13 | Plan: no public review replies | Done (#104) | 2026-12-01 |
| C-14 | Plan: no taxes | Done (#107) | 2026-12-01 |
| C-15 | Plan: bank transfer as a payment method | Not started (phase 12) | 2026-12-01 |
| C-16 | Plan: 10 minutes for every request | Done (#108) | 2026-12-01 |

## Current reconciliation and remaining execution
- See `REMAINING_EXECUTION_PLAN.md` for all 82 unresolved requirement IDs and Phase 11 acceptance criteria.
- The repository's direct-to-main workflow and deferred staging are recorded decisions; this reconciliation is isolated in a review branch. No merge, deploy or live migration is authorized by this review. Resolve any conflicting instructions with the owner before release.
- Do not mark requirements Done solely because a PR merged or a build passed.
