# Implementation plan

How to build the master plan (see [`MASTER_REQUIREMENTS.md`](MASTER_REQUIREMENTS.md)) in the order of the plan's «القسم الرابع», on this codebase.
Status on 2026-12-01: step 1 (audit + register) is done. Nothing else has started.

## Gate 0: what must happen before any feature phase

1. **The feature freeze** (`AGENTS.md` §0, conflict C-00). Maher (`mmaher32`) and the owner must do one of these, in a merged PR:
   - lift the freeze for this plan, or
   - narrow the plan to "allowed" work: fixes, tests, finishing half-done features, simplifying, hiding unused features.
2. **The owner answers conflicts C-01 … C-16.** Each answer is one line: "follow the plan" or "keep today's rule". Record each answer in this file under "Decisions".
3. **Critical security fixes S-01 and S-02** are merged and tested. They are allowed under the freeze, so they can start now.
4. **A staging environment** (S-05): a Railway staging service and a separate Supabase project. Phases 09–12 touch money and subscriptions. Today every push to `main` deploys to ehlaqly.com, and there is only one database.

## Rules for every phase

These come from `CLAUDE.md`, `AGENTS.md` and the plan.

- One branch and one PR per phase, or smaller. Never push to `main`: Railway deploys every merge.
- Business rules go in SQL migrations made with `node scripts/new-migration.cjs`. Before changing a function, copy its live version: `node scripts/db-map.cjs NAME`.
- Apply migrations only from an up-to-date `main` after merge.
- Keep plan keys, subscription ids and historical invoices. Rename; don't re-key.
- Prices and limits live only in the `plans` table and admin settings. Never in UI code.
- Each phase needs DB tests in `src/lib/db.billing.test.ts`, plus `tsc`, `vitest` and `next build` green.
- After each phase, run the plan's «القسم الثالث» independent review. Add a table: Requirement | Implemented | Tested | Result | Evidence | Remaining Issues.
- Write the docs the plan lists in the phase that first needs them. For example, `SECURITY_AUDIT.md` with S-01, `PERMISSIONS_MATRIX.md` in phase 02, and `ROLLBACK_PLAN.md` before the first risky migration.

## Order of work (the plan's «القسم الرابع»)

| Step | Content | Phases (prompts) | Depends on | Main risks |
|---|---|---|---|---|
| 1 | Audit, security, backups, critical fixes | — | — | ✅ Audit done. Still open: S-01, S-02, S-03, a backup / restore check |
| 2 | Infrastructure, auth, DB, permissions, plans | 02, 05 (auth part), 08 (roles part) | Gate 0; C-02, C-03, C-09 | Re-pricing live shops; the new System tier touches every tier check |
| 3 | Identity, design, navigation, More, dashboard | 01, 02 (nav), 03, 04 | Step 2 (navigation depends on the plan) | Many screens change at once; keep the PRs small |
| 4 | Bookings, queue, chairs | 06, 07 | Step 2 (limits) | Concurrency in the queue; C-12, C-16 |
| 5 | Money, admin system, invoices, staff, stock | 08, 09, 10, 11 | Steps 2 and 4; staging | Money correctness; returns and edits of approved invoices; payroll |
| 6 | Subscriptions, payment, branches, referrals, promo codes | 12, 13 | Step 2; C-04 … C-08, C-15 | Live shop trials and credits change |
| 7 | Customer app and admin | 14, 15 (admin part) | Steps 2–6; C-09, C-10, C-13 | Customers signed up with Google or anonymously |
| 8 | Independent review, security, performance, tests, launch and rollback plan | 15 | Everything | — |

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
| 09 | POS, invoices, accounts | sale, void, money accounts, ledger, P&L, CSV | split payment, credit (آجل) and debts, returns, edit with history, PDF, 58 / 80 mm, barcode | XL |
| 10 | Staff and payroll | salary + commission %, advances, bonuses, payouts | pay types and cycles, attendance rules, leave, payslip PDF, worker self-service | XL |
| 11 | Stock and suppliers | items, stock moves, purchases, suppliers | warehouses, units, stock count, transfers, weighted average cost | XL |
| 12 | Subscriptions and branches | manual payment with proof, admin confirm, coupons | 7-day temporary activation, 7-day grace, upgrade / downgrade, bank transfer, branch billing | XL |
| 13 | Referrals and promo codes | QR referrals, shop referrals, % coupons | new reward rules (C-04, C-05), one-use codes, amount / free-period codes, campaigns | L |
| 14 | Customer, reviews, FAQ | nearby, shop page, booking, reviews, favourites | 3 tabs, phone-only sign-in (C-09), no reply (C-13), FAQ bot | L |
| 15 | Admin, security, performance, release | admin pages, RLS, headers, rate limits | platform roles, 2FA, audit log, feature flags, tickets, staging, E2E tests | XL |

## Data migrations that need a backup and a rollback plan first

Each is a separate PR with a dry run on staging:

1. Plans re-price and rename (C-02), and the new System row (C-03).
2. Trial / launch-offer change for current shops (C-06).
3. Referral credits conversion (C-04), if the owner chooses to convert.
4. Coupon rule change (C-05b), for shared codes already in use.
5. Subscription states for temporary activation and the 7-day grace (C-07, C-08).

## Decisions (owner fills in)

| # | Decision | Date |
|---|---|---|
| C-00 | | |
| C-01 … C-16 | | |
