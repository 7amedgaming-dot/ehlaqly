> 2026-12-20 · Owner decision superseding the optional-only rollout in #652. Default to light Liquid Glass. Keep stored styles and modes. Use real cover, rating, price floor and queue information, never assume a haircut price or invent an appointment time. Keep the desktop and phone desk within its assigned plan and permissions.

> 2026-12-16 · Phase 12 · #501 / #368. Commercial 2 and 3 complete (100% each). #578 (5ece26b) CI 49892305671, migration 20261216195639 applied Staging → backup 49893686329 → Production. Exact profit and posting verified under rollback on Staging. Signed-in Staging browser acceptance with seed accounts and billing RPCs routed through a rolled-back transaction for a temporary new paid shop: mobile proof and balance refresh, desktop upgrade and renewal. No real money, persisted test shops or legacy changes. Commercial 7 at 85% pending release of 20261216201428. Owner approved Q-06/Q-07. Server catalog, owner, marketing and payment panels, paid badge and separate sponsored slot. Next: CI, Staging, backup, Production, acceptance.

> 2026-12-16 · Phase 12 · R19/R20 · #501 / #368. #572 released at 5c88cd6, including #562 and #565. CI 49887013287 (667f10a) and 49888109240 (main) passed. Staging → encrypted backup 49888331433 → Railway Production 7ce62556. Both environments returned 200 on /api/health, /barbers and /barber. Local tsc, migration order, lint (warnings only), build, 917 tests and 6 checkout cases at each of desktop and mobile passed. QuotaAddon refreshes on focus or request. Subscribe ignores stale coupon replies. Staging SQL rehearsal using owner/admin contexts and a temporary new shop verified all 6 add-on invoice amounts, transfer proof, one grant after repeated approval, alerts at 70/90/100, no overrun or rollover, renewal and upgrade. Rolled back and confirmed the shop was gone. No real transfer or legacy edits. Signed-in acceptance and ledger work completed with #578.

> 2026-12-16 · Commercial 5/6 · Q-08. Marketing catalog 95%, orders 95%. Owner browser fixture covers ordering, WhatsApp URL and refresh. Staging rollback verified owner order, admin approval and documented manual refund. No cash moved. Prior #549 live at 058feed, database guard verified 0/73 enrolled. Owner confirmed Q-01, Q-03 and Q-04, see commercial register.

# Implementation plan

> 2026-12-16 · Phase 12 · R19/R20 · #501 / #547. Owner confirmed [new shops only](archive/SUBSCRIPTION_V2_NEW_SHOPS_ONLY.md). All earlier instructions to migrate existing shops are withdrawn. 2026-12-16 · R19/R20 · #501. Guard #547 merged. New-shop enrollment migration 20261216033824 and PGlite regression added. Enrollment remains OFF. 0 of 6 new plans publicly activated (0%). No change to overall completion. Admin #527 empty state merged in #548. No full requirement closed.

How to build the master plan (see [`MASTER_REQUIREMENTS.md`](MASTER_REQUIREMENTS.md)) in the order of the plan's «القسم الرابع», on this codebase.

> **Staging is the very last item of every plan** (owner's decision, 2026-12-02): a staging environment, backups with a tested restore, and the rollback plan come after all the other work, right before launch. Until then all work goes straight to `main` with DB tests.
Status on 2026-12-02 (`9ae21de`): 135/220 requirements recorded Done; phases 09 and 10 marked complete, phases 01–08 partially complete, phases 11–15 unfinished. Earlier phase PRs merged; next implementation phase is 11. Baseline CI and the live migration ledger were checked against 9ae21de. See (removed 2026-12-02; see HANDOFF.md) for the scope of production checks. See `archive/REMAINING_EXECUTION_PLAN.md`.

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
- Apply migrations only from an up-to-date `main` after merge.
- Keep plan keys, subscription ids and historical invoices. Rename; don't re-key.
- Prices and limits live only in the `plans` table and admin settings. Never in UI code.
- Each phase needs DB tests in `src/lib/db.billing.test.ts`, plus `tsc`, `vitest` and `next build` green.
- After each phase, run the plan's «القسم الثالث» independent review. Add a table: Requirement | Implemented | Tested | Result | Evidence | Remaining Issues.
- Write the docs the plan lists in the phase that first needs them. For example, `SECURITY_AUDIT.md` with S-01, `PERMISSIONS_MATRIX.md` in phase 02, and `ROLLBACK_PLAN.md` before the first risky migration.

## Order of work (the plan's «القسم الرابع»)

| Step | Content | Phases (prompts) | Depends on | Status (2026-12-02, checked live) |
|---|---|---|---|---|
| 1 | Audit, security, critical fixes | — | — | ✅ Audit; S-01 … S-04 fixed. Backups and staging moved to step 9 |
| 2 | Infrastructure, auth, DB, permissions, plans | 02, 05 (auth part), 08 (roles part) | Gate 0; C-02, C-03, C-09 | Plans and System tier merged (#111); phone-only sign-up (#110); terms consent (#122). Roles merged (#126) |
| 3 | Identity, design, navigation, More, dashboard | 01, 02 (nav), 03, 04 | Step 2 | ✅ 01 (#150) and 03 (#152) done; 02 ✅ done (R6.5 closed with phase 12 part 9); 04 ✅ done |
| 4 | Bookings, queue, chairs | 06, 07 | Step 2 (limits) | Mostly merged (#108, #113 – #119). Left: drag and drop, auto close, filters by service / barber |
| 5 | Money, admin system, invoices, staff, stock | 08, 09, 10, 11 | Steps 2 and 4 | 08 merged (#126, #132). ✅ 09 and 10 done (2026-12-02). 11 next |
| 6 | Subscriptions, payment, branches, referrals, promo codes | 12, 13 | Step 2; C-04 … C-08, C-15 | 12: ✅ 14/14 (grace, temporary activation, launch offer dates, upgrade / downgrade, staff limits, payment history, branches: billing, management, moves, pause, archive). 13: 7/10 |
| 7 | Customer app and admin | 14, 15 (admin part) | Steps 2–6 | ✅ 14 done (FAQ bot #145). 15 admin: roles and 2FA (#140), flags and maintenance (#143) built; R25.x mostly left |
| 8 | Independent review, security, performance, tests, rollback plan | 15 | Everything | Security audit merged (#131); review post-audit migrations |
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
| 10 | Staff and payroll ✅ | salary + commission %, advances, bonuses, payouts | pay types and cycles, attendance rules, leave, payslip PDF, worker self-service | XL |
| 11 | Stock and suppliers | items, stock moves, purchases, suppliers | warehouses, units, stock count, transfers, weighted average cost | XL |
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

- 2026-12-05 (R9.10): The owner made service selection optional for each person in customer bookings. A skipped selection uses the existing 30-minute default, with the service and price decided at the shop.

#105 (merged 2026-12-01, approved by Maher) lifts the freeze for this plan and sets "the plan wins" for every conflict. Narrower owner decisions are noted per row.

| # | Decision | State | Date |
|---|---|---|---|
| C-00 | Freeze lifted for the master plan, one phase per PR, in the plan's order | Done (#105) | 2026-12-01 |
| C-01 | Plan: home visits off everywhere; history kept | Done 2026-11-30; leftovers R4.4 still Pending | 2026-11-30 |
| C-02 | Plan: four plans; keys `start` / `pro` / `chain` kept and renamed | Done (#111) | 2026-12-01 |
| C-03 | Plan: new «System» tier, EGP 150, hidden from customers | Done (#111) | 2026-12-01 |
| C-04 | Plan: 10 finished first services = 1 free month | Done (#128; migration applied live) | 2026-12-01 |
| C-05 | Plan: shop invite rewards the inviter only | Done (#128; migration applied live) | 2026-12-01 |
| C-05b | Plan: promo codes one use in total, must expire | Done (#128; migration applied live) | 2026-12-01 |
| C-06 | Plan: date-based launch offer | Done (#148, R19.8); new offer from 31 Dec 2026 by the owner's decision of 2026-12-22 | 2026-12-01 |
| C-07 | Plan: 7-day temporary activation on proof | Done (#147, R19.3) | 2026-12-01 |
| C-08 | Plan: 7-day grace after a paid period | Done (#147, R19.7) | 2026-12-01 |
| C-09 | Owner: new customer accounts by phone only; Google still signs in existing accounts and can be linked; «دخول سريع» stays | Done (#110) | 2026-12-01 |
| C-10 | Plan: customer tabs الرئيسية · حجوزاتي · حسابي | Done (#108) | 2026-12-01 |
| C-11 | Plan: barber self-delete with confirmation and a recovery period | Done (phase 04, R8.12: 30 days to withdraw) | 2026-12-02 |
| C-12 | Plan: no external queue screen | Done (#104) | 2026-12-01 |
| C-13 | Plan: no public review replies | Done (#104) | 2026-12-01 |
| C-14 | Plan: no taxes | Done (#107) | 2026-12-01 |
| C-15 | Owner clarification: InstaPay for the bank account and Vodafone Cash for the wallet, both on the same number | Configured and verified through the live payment settings | 2026-12-02 |
| C-16 | Plan: 10 minutes for every request | Done (#108) | 2026-12-01 |
| B-01 | Branches (R20.1, R5.7): the main shop is the one branch Business includes; each extra branch is billed to the main shop's period end; a main shop that leaves Business has its branches locked with their data kept (the downgrade is not blocked). Taken by the agent from the plan text; the owner can change it | Done (phase 12 part 7) | 2026-12-02 |
| B-02 | Backups (R30.1): no paid Supabase plan for now, so no scheduled backups and no restore drill. Owner's decision | Deferred | 2026-12-05 |
| B-03 | Per-shop plan (R25.3): an admin plan change applies to the running period with no invoice; the next renewal is quoted on the new plan. Per-shop limits sit on top of the plan, empty = the plan's value. Taken by the agent; the owner can change it | Done | 2026-12-05 |

## Current reconciliation and remaining execution
- See `archive/REMAINING_EXECUTION_PLAN.md` for all 85 unresolved requirement IDs and Phase 11 acceptance criteria.
- The repository's direct-to-main workflow and deferred staging are recorded decisions; this reconciliation is isolated in a review branch. No merge, deploy or live migration is authorized by this review. Resolve any conflicting instructions with the owner before release.
- Do not mark requirements Done solely because a PR merged or a build passed.

## Owner update — 2026-12-02

Owner update: the NEW-01–NEW-09 register governs the new UI changes. Keep payments behind verified merchant configuration, while continuing independent work.

NEW-05: use one internal return-path validator across phone login and OAuth/linking. R9.6 keeps only the shop name and area in a per-account, per-tab draft.

R10.13 and R11.5: the booking RPC records operational completion for POS plans. Invoice-now opens the same POS cart used for deferred bookings. Register revenue when POS issues the invoice and keep the earned loyalty discount. Migration 256 safeguards older clients and the dashboard history requires POS access.

R12.1 exposes operational destinations from the existing dashboard grid. Calendar, accounts and shop tiles open the requested existing subview and use the same permission checks.

R12.2 uses the existing shop-scoped search and per-user favorite RPCs. Keep the compact «المزيد» search for mobile and show the same search from the desktop sidebar.

R25.8: keep tickets in «محتاج مساعدة؟» for signed-in users and the admin support tab for staff. Restrict ticket reads, replies and state changes at the database boundary.

R25.2: export the authorized dashboard statistics and aggregate books for the selected period. Use UTF-8 CSV, Excel XML and a dedicated print layout for browser Save as PDF. Keep the existing monthly revenue CSV for accounting imports.

R25.1: expose booking reference, shop, status, and time to platform support and admins through an explicit permission and a stable cursor. Customer search follows the existing account-read permission and returns a masked phone number.

R27.7: use the same request key when the customer or desk retries an unchanged booking. Persist the desk result in the same transaction as the booking, protect complete service-duration overlap using the existing shop lock, and verify POS retry does not accrue a second commission.

R21.10: serialize invitation link edits and reject cycles. Let a platform reviewer flag or clear a reward with a reason, and surface a fully refunded first payment or same owner as review signals. Record the decision in the platform audit log.

R21.9: issue unique, fixed-EGP subscription coupons whose batch face value stays within the campaign's budget. Pause future use without canceling orders that already used the code. Report counts and face value without treating the coupon's nominal value as an accounting expense.

R25.5: permit a 15-minute, read-only operational support view per operator and shop. Record the reason and open/close in the platform audit log. No customer contact data is included in the session view.

R27.4: normalize recovery, email signup and protected identity-link initiation before lookup and delivery. Apply caller and destination limits before accepting each request, and reserve OTP attempts atomically before comparing mail codes. Preserve development echo and review the current unverified phone fallback separately.

R25.4 uses Cairo date boundaries and an opt-in featured sort. Preserve the default customer sort and the older admin RPC.

R21.5 keeps the existing invitation code and reward history, and adds the same PNG poster for downloading, printing or saving as PDF.

R10.14 extends the request log through the staff-scoped `shop_request_history` RPC. Keep the older RPC for old clients.

Owner decision, 2026-12-03: NEW-09 is deferred. Retain `codex/paymob-test` and plan records. Manual payments are the current flow.

R10.3 extends the existing `book` contract with per-person service and barber selections, retaining legacy calls. The server uses the existing shop lock and barber eligibility trigger.

R10.6 uses the effective plan in the desk and at request acceptance, including older shops with a stale auto-accept setting. System desk bookings continue through the existing internal flow.

R10.10 uses the existing staff cancellation guard with a reason and the existing authorized booking contact responses. The customer can cancel remaining pre-service members without changing those already in service.

- 2026-12-03, R11.8 (owner): «auto close» means both: requests close and open with the working hours, and the queue closes while the wait is over «أقصى انتظار» and reopens when it drops. Manual open / close always stays possible.
- 2026-12-03, R11.2 (owner): «a fixed or changing worker» means the worker keeps their own record (account, commission, attendance, pay, bookings stay on their chairs row) and a changing worker sits on a different physical seat each day. No record moves to another worker.

## Approved update — 2026-12-07

The [2.0 execution plan](archive/plan.md) supersedes the older queue entitlement. C-02 / R5.7, R6.1 and R11.1 need reconciliation for the Pro-only queue. Keep the plan keys, database prices, limits and historical data. Test application and appointment compatibility before any release of a migration changing entitlements. Paymob remains deferred.


## Barber Smart Home — 2026-12-13

The owner-approved packages A–F are tracked in [BARBER_SMART_HOME_PLAN.md](archive/BARBER_SMART_HOME_PLAN.md). A (#364), B (#384) and C (#388, security follow-up #389) are merged and deployed to Staging and Production. C adds per-person/per-shop home module order and visibility, permission-filtered favorites, permanent «كل الأقسام», and presentation-only simple/full mode. Main CI #49043877988 passed (87 Vitest files / 825 tests, 57 E2E, TypeScript, lint, audit and build); migrations `20261212224957_barber_home_modules.sql` and `20261213000100_home_module_helper_search_path.sql` are applied in both databases. Railway Staging `e3132460` and Production `677086be` are SUCCESS/Online on `923c015`; Supabase mutable-search-path advisor is back to baseline 43. Manual live browser walkthrough was not separately performed; Railway health and CI E2E are verified. Package D is next. No pricing, entitlement or Subscription V2 activation change.

## Admin Dashboard 3.0 and documentation conflicts — 2026-12-12

[ADMIN_3_MASTER_PLAN.md](ADMIN_3_MASTER_PLAN.md) registers A3.1 – A3.11 from the owner's continuation protocol. Dependencies: the open refactor plan (one phase PR at a time, `AGENTS.md` §3), A3.1 before any feature, A3.3 before A3.4, and the owner's money rules before A3.6 / A3.7.

Conflicts found while registering it. Not settled by guessing; each needs the owner or the rule named:

| # | Conflict | Rule applied until the owner answers |
|---|---|---|
| D-01 | The old `docs/archive/NEXT_SESSION_PROMPT.md` asked for a `Co-Authored-By` line; `AGENTS.md` §3 forbids AI signatures. | `AGENTS.md` wins: no AI signature. The prompt was rewritten. |
| D-02 | `docs/archive/REFACTOR_HANDOFF.md` says «لا دور في Business»; the owner's decision of 2026-12-07 (HANDOFF, IMPLEMENTATION_STATUS) keeps the queue on Pro and Business. | The newer, explicit owner decision (2026-12-07) stands; no entitlement change. Ask the owner whether the refactor line means something else. |
| D-03 | The old prompt lists Sign in with Apple as cancelled (2026-12-07); HANDOFF 2026-12-09 says the owner put it back on. | The newer decision (2026-12-09): button stays, waits for the owner's Services ID and key. |
| D-04 | The old prompt says Railway deploys on its own after a merge; `AGENTS.md` §3 says someone presses Deploy. | Check the actual Railway deployment and SHA every time; assume neither. |

## Marketing and account development

Use the owner's December 12 development plan as the acceptance reference. Open one implementation PR at a time from current main. Record isolated test and staging evidence before release.

| Order | Work | Acceptance gate |
| --- | --- | --- |
| 1 | Audit and recovery point | Record the starting commit, overlapping diffs, permissions, existing navigation, build and browser evidence. Verify the database backup and restore in staging before any production migration. |
| 2 | Account UI | Reuse existing destinations and permission checks for both audiences. Cover all four barber plans and the worker role. Capture real browser screenshots and test AR/EN, light/dark and keyboard navigation. |
| 3 | MEDIA ZONE foundation | Add a barber-owner entry gated by the server feature settings across the four plans. Use the supplied contact links and the approved original logo. |
| 4 | Fixed packages | Seed the approved 30-day catalogue in the database. Read public amounts from the server. Keep fixed-package accounting fields private and preserve existing plan prices. |
| 5 | External ads calculator | Calculate progressive marginal commission in minor units on the server. Test all boundaries and the 2,362.50 EGP example. Gate requests by the approved minimum and save a price revision with each quote. |
| 6 | Orders and manual payment | Record the order before opening WhatsApp, avoid duplicates and validate state transitions. Reuse payment evidence patterns with private files and separate marketing accounting. |
| 7 | Verification | Keep business identity review and paid entitlements separate. Reject duplicate coverage for the same period. Apply expiry and renewal from server data. |
| 8 | In-app ads | Eligibility requires an approved creative and reviewed payment. Reuse location and listing eligibility, retain organic distance sorting, and limit event collection. |
| 9 | About and contributors | Reuse the existing About route and brand assets. Publish contributor and partner details when approved. |
| 10 | Help center | Build on the existing FAQ, guides, tickets and video settings. Keep unpublished content private and load media on demand. |
| 11 | Admin | Use explicit platform permissions and audit operations for marketing, moderation, pricing and help content. Preserve mandatory legal and security navigation. |
| 12–14 | Security, performance, regression and visual review | Use isolated test data, exercise app journeys across roles and platforms, and compare before/after evidence. |
| 15 | Release | Validate staging, restore and rollback, document behavior and obtain release approval. |

Reuse the live definitions of `shop_listed`, `shop_entitlements`, `require_owner`, platform permissions, support tickets, FAQ and video storage. Keep marketing entitlements distinct from subscription plan capabilities and keep existing verification records intact while reconciling their source. A paid feature may never bypass the System Only customer-listing restriction.

Before publishing, record the approved campaign minimum and whether the Ehlaqly exception applies, the production Meta tax treatment, any fixed-package reference prices or accounting rates, verification duration for the upper tiers, upgrade and renewal rules, and local ad radius and capacity. Confirm which payment evidence workflow applies, the official logos, contributor spellings and consent, tutorials, final support content and any legal changes. Draft or unapproved records stay hidden.

## Owner decision — 2026-12-13: retire support chatbot
R8.9/R24.1–R24.3: the owner cancelled the support chatbot (H101) for customers, barbers and admin. Retain direct WhatsApp/email, existing support tickets, guides/videos, independent public landing FAQ and booking chat. Remove bot-specific client UI and admin preview/controls; preserve historical SQL, tables and RPC contracts (no data purge). Existing old cached clients are not covered by UI removal until refreshed. A server flag retirement may be performed through the approved configuration/release process if needed. Pending CI and rollout; do not reintroduce the chatbot as remaining work.

## Owner decision — 2026-12-24: Ehlaqly AI
R24.4: the owner approved a real AI assistant on free providers for the admin, barbers and customers. The support chatbot with fixed answers retired on 2026-12-13 stays retired. No paid plan or billing without a new approval. Design, providers, privacy and what is left: [Ehlaqly AI.md](<../Ehlaqly AI.md>).

## Admin OS 4.0 — 2026-12-14

Owner approved EHLAQLY ADMIN OS 4.0 on 2026-12-14; see `docs/ADMIN_DASHBOARD.md`. First candidate A4-01/A4-02: preserve #books and books permission, label السيستم, Cairo date presets, guard expense input and concurrent clicks; isolated E2E added. No new financial ledger or schema, no live financial writes; CI and release pending. Server-side idempotency, manual revenue, treasuries, accounting reconciliation and advanced metrics remain subsequent phases.


## Unified Smart Login 2.0 — 2026-12-15
**Unified Smart Login 2.0 (owner approved 2026-12-15; live on Production: `GET /api/auth/unified-phone` → enabled, login screen checked 2026-12-18; Staging stays off, no message keys):** Customer mobile-first entry, one existing signup OTP, verified existing customer sign-in without changing password, new verified registration after name/terms, guest browsing without credentials, existing Google and legacy fallback. Shared booking sheet preserves its existing onIn and return path. Runtime flag `UNIFIED_PHONE_LOGIN=1` is OFF unless explicitly set; require OTP_SECRET and outbound OTP enabled. Admin/barber, unverified phones, enrolled MFA and retired/suspended accounts remain on existing paths; never recreate or merge old identities. No SQL migrations. New proof HMAC, expiry, nonce/one-use rate limit and role/phone eligibility tests included. Full CI, real staging OTP/MFA/session/registration/concurrency and booking draft acceptance pending; do not enable production or mark #356 resolved. No OTP messages sent by this coding session.



**New-account order — owner decision 2026-12-15:** a new account asks, in this order, for account type, name, phone, password and password repeat (plus the terms tick), then the WhatsApp code. This replaces "after OTP, name + type" for new accounts. `UnifiedPhoneEntry.tsx` has a «حساب جديد» form (welcome, phone step, the password screen's tab and `mode=signup` links) that uses the existing `/api/otp/send` + `/api/account`. A number with no account that came through phone sign-in fills the same form after its code, with no second code; `/api/auth/unified-phone` `register` now takes that password. Phone sign-in for existing accounts is unchanged. The older form stays only for when codes are off or reversed. No migration. Released to production on `3ce5204` (#489). Follow-up: a number confirmed only by a «دخول سريع» guest used to get the legacy answer (409) from phone sign-in; `/api/auth/unified-phone` now uses the shared `phoneOwner`, so the person makes the account and the guest's bookings move to it (`mergeGuests`) before the number is marked verified.

**Unified Login account type — owner decision 2026-12-15:** after OTP, only new accounts choose «حساب عادي (زبون)» or «حساب حلاق» beside name/consent. Verified existing customer/barber accounts follow the server profile role; admin, suspended, deleted, unverified and enrolled MFA accounts retain legacy handling. New barber signup still goes through existing Gmail/phone and shop registration gates; role alone grants no shop membership. Booking sheet sends barber accounts to /barber without confirming a customer booking. Guest and Google unchanged. Prior #470 is merged and Railway Production SUCCESS on `2b1115e`; owner requested skipping real OTP acceptance, which remains unverified. This follow-up is candidate only, CI pending, no migrations or production data changed. Other open Admin PR #471 is independent; do not merge on a stale base.

**A3.5 — owner decision 2026-12-15:** «باسم الحلاق عادي لحد ما يسجل بنفسه». The admin-added shop is kept as a draft under the barber's name and phone (not a shop, never shown to customers); it becomes a real shop owned by the barber only when he signs in with that phone verified by the WhatsApp code and links it. The admin never owns it.


**2026-12-15 — A4-02/A4-03 simple finance workspace (candidate):** split `#books` into summary, expenses, treasuries, pending invoices and reports; preserve server RPCs, financial definitions, permission checks and export scope. Expense drafts survive section switching; treasury report uses the exact selected dates. Mobile E2E fixtures updated for navigation and existing financial safeguards. No migration. CI, merge and live acceptance pending; no live financial data changed.


**Owner decision 2026-12-15 — OTP cost reduction:** existing customer/barber sign-in uses country + mobile → password → authenticated server role; no signup OTP sent for ordinary login. New account still verifies by OTP; password recovery uses existing reset methods. Old unified verification cannot grant a session to an existing account. Preserve MFA and other security/ownership verification, signup, Google, booking return path and existing accounts. Candidate only; CI, integration and release pending.

Central admin control AC-01: implementation under review on feat/admin-central-appearance. Reuses admin_set_flag/app_flags and platform-sensitive permission; no schema change. Central theme/style override, offline cache, user-preference restoration and clear locked controls. Unit tests pass; full suite/browser and release pending. Inactivity/response defaults in docs/تحكم الادمن.md are approved, but AC-02–07 remain unimplemented/unverified; no live restrictions enabled.

**Refund rules — owner decision 2026-12-23** (for shops paying احلقلي; not published, an Egyptian lawyer reviews the text first): (1) the first plan payment comes back in full within 14 days if no احلقلي booking was accepted after paying, and the plan stops; (2) no refund for the rest of a month or year when the shop stops midway, the plan runs to its end; (3) an outage of more than 24 hours in a row on our side extends the plan by the same time; (4) reply within 3 working days, transfer within 7; (5) no refund for a shop closed for breaking the terms. The existing payments screen records these refunds, no code change. After the lawyer: add the text and the 7 temporary days to `/terms` and publish a new terms version.
