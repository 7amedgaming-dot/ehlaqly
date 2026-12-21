> 2026-12-20 · R3.6 / R6.2 · [x] #652 optional style deployed. [x] Default light glass, photo cards and simpler barber dashboard implemented. [ ] Verify updated release on production.

> 2026-12-16 · Phase 12 · #501 / #368. Commercial 2 and 3 complete (100% each). #578 (5ece26b) CI 49892305671, migration 20261216195639 applied Staging → backup 49893686329 → Production. Exact profit and posting verified under rollback on Staging. Signed-in Staging browser acceptance with seed accounts and billing RPCs routed through a rolled-back transaction for a temporary new paid shop: mobile proof and balance refresh, desktop upgrade and renewal. No real money, persisted test shops or legacy changes. Commercial 7 at 85% pending release of 20261216201428. Owner approved Q-06/Q-07. Server catalog, owner, marketing and payment panels, paid badge and separate sponsored slot. Next: CI, Staging, backup, Production, acceptance.

> 2026-12-16 · Phase 12 · R19/R20 · #501 / #368. #572 released at 5c88cd6, including #562 and #565. CI 49887013287 (667f10a) and 49888109240 (main) passed. Staging → encrypted backup 49888331433 → Railway Production 7ce62556. Both environments returned 200 on /api/health, /barbers and /barber. Local tsc, migration order, lint (warnings only), build, 917 tests and 6 checkout cases at each of desktop and mobile passed. QuotaAddon refreshes on focus or request. Subscribe ignores stale coupon replies. Staging SQL rehearsal using owner/admin contexts and a temporary new shop verified all 6 add-on invoice amounts, transfer proof, one grant after repeated approval, alerts at 70/90/100, no overrun or rollover, renewal and upgrade. Rolled back and confirmed the shop was gone. No real transfer or legacy edits. Signed-in acceptance and ledger work completed with #578.

> 2026-12-16 · Commercial 5/6 · Q-08. Marketing catalog 95%, orders 95%. Owner browser fixture covers ordering, WhatsApp URL and refresh. Staging rollback verified owner order, admin approval and documented manual refund. No cash moved. Prior #549 live at 058feed, database guard verified 0/73 enrolled. Owner confirmed Q-01, Q-03 and Q-04, see commercial register.

# Remaining execution plan — 2026-12-02

> 2026-12-16 · Phase 12 · R19/R20 · #501 / #547. Owner confirmed [new shops only](SUBSCRIPTION_V2_NEW_SHOPS_ONLY.md). All earlier instructions to migrate existing shops are withdrawn. 2026-12-16 · R19/R20 · #501. Guard #547 merged. New-shop enrollment migration 20261216033824 and PGlite regression added. Enrollment remains OFF. 0 of 6 new plans publicly activated (0%). No change to overall completion. Admin #527 empty state merged in #548. No full requirement closed.

> Updated 2026-12-05: the register has 209/220 original requirements marked done. NEW-09 stays deferred. Release readiness is tracked separately.
Baseline: [9ae21de](https://github.com/mediazone2025-web/ehlaqly/commit/9ae21dee4033af08f81628e2bdc6308d3951daef). Master register: 135/220 Done (61.4%), 85 To do. These are documented implementation flags, not independently verified release readiness. Phases 09 and 10 are marked complete. Keep existing behavior and preserve historical records. The original reconciliation was documentation-only. The owner subsequently authorized tested compatible changes and production verification.

## Execution order
1. Verify baseline CI, migration ledger, branch policy and test environment through approved read-only checks. Reconcile the historical live-DB migration note before shipping more DB code.
2. Phase 11: inventory foundations, purchasing, stock count, costing/reporting; coordinate branch features with Phase 12.
3. Phase 12: subscriptions, payments, branch isolation and branch billing; then finish cross-branch inventory and prices.
4. Complete 13–14 (referrals, FAQ), then reconcile 01–08 remaining requirements.
5. Complete 15, regression, staging, restore drill and release readiness review. Escalate risks requiring a backup before a destructive operation; do not run such operations on production.
   
## Phase 11 work packages and acceptance criteria
Existing evidence in register: `shop_items`, `stock_moves`, `shop_item_stock`, `acc_purchases`, `acc_suppliers`. Before editing, inspect their latest definitions, POS sale/void/return functions, permissions, tests and migration order. Do not recreate existing models.
| Package | Requirements | Acceptance |
|---|---|---|
| 11A catalog & stock invariants | R18.3, R18.4 | Preserve item IDs and historical receipts; explicit positive conversion factors, unique barcode scope, variant handling; no negative stock under concurrent checkout; low stock, expiry, damage/loss tests |
| 11B warehouses and purchase receipts | R18.5, R18.6, R18.7 | Scoped warehouse balances; partial receipt idempotency; supplier balances reconcile, freight allocation and return reversals; unauthorized cross-shop access fails |
| 11C inventory count & costing | R18.8, R18.10 | Draft count, owner approval, audited adjustments, weighted average cost with decimal-safe arithmetic and defined zero-stock behavior; valuation/report and label tests |
| 11D branch integration | R18.9 and branch-specific parts of R18.3 | Depends on R20.1–R20.3; explicit source/destination authorization, transactional transfer and history. Do not mark completed before branch integration is tested. |
   
Test every path in isolated PostgreSQL/PGlite as appropriate, plus browser integration; test duplicate retries, negative quantities, concurrent sales, purchase returns, rounding, branch/tenant isolation and plan restrictions. Keep no supplies-consumption feature (R18.1). No destructive production tests. Preserve original invoice amounts and reversals. No schema migration is provided by this document.

## Requirement checklist from the original audit
### Phase 01 — 14/14 marked Done
- [x] **R3.4** — One set of design tokens and shared components (fonts, buttons, icons, cards, radii, spacing)
- [x] **R3.5** — Arabic and English, RTL / LTR
- [x] **R3.8** — Responsive on phone, tablet and computer; safe areas; navigation never covers content
- [x] **R3.9** — Loading, empty and error states on every screen
- [x] **R3.10** — Accessibility and keyboard use

### Phase 02 — 16/16 marked Done
- [x] **R5.5** — Basic: platform visibility and manual accept only; no money system, staff, stock or chairs
- [x] **R5.7** — Business: everything in Pro; one branch included; extra branches 1,000 / 10,000 EGP each
- [x] **R5.8** — One server-side entitlements system (not just hidden buttons)
- [x] **R5.11** — Lucide icons and colours per plan
- [x] **R6.2** — Floating glassmorphism bar, clear labels, highlight «بيع», the active page and the request count
- [x] **R6.3** — Sidebar on computers
- [x] **R6.4** — Remember the last page, scroll position and drafts
- [x] **R6.5** — Branch management only inside the system

### Phase 03 — 9/9 marked Done
- [x] **R7.3** — Sales of services, products and drinks; expenses, profit, debts, cash
- [x] **R7.4** — Shortcuts: add invoice, expense, booking
- [x] **R7.5** — Reorder / hide cards per user and permission

### Phase 04 — 12/12 marked Done
- [x] **R8.2** — Owner and shop data on one screen; edit name, address, photos, cover and their order
- [x] **R8.6** — Customise cards and navigation without changing brand colours; synced per user; reset
- [x] **R8.9** — Direct WhatsApp / e-mail / support tickets / guide / videos; chatbot removed by owner decision 2026-12-13, merged/deployed in #417 (`2bd6271`)
- [x] **R8.12** — Delete account with confirmation, review and a recovery period

### Phase 05 — 16/17 marked Done
- [ ] **R9.5** — Ehlaqly name and logo on Google sign-in; own auth domain; safe redirect URLs
- [x] **R9.6** — Quick sign-up: shop name + phone, then plan, then finish later with autosave
- [x] **R9.10** — Optional services per person, valid catalog prices and durations for selected services, valid appointment times
- [x] **R9.15** — Ready product and drink lists

### Phase 06 — 17/17 marked Done
- [x] **R10.1** — Show customer appointment availability by time and offer the next available appointment
- [x] **R10.3** — Several people and services; a service and barber per person
- [x] **R10.6** — Basic manual only; Pro / Business manual or auto; System internal manual
- [x] **R10.10** — Barber cancels with a reason; customer cancels before service; call and WhatsApp
- [x] **R10.13** — Basic «تم تقديم الخدمة»; Pro / Business finish + invoice now or later
- [x] **R10.14** — Tabs new / confirmed / done / cancelled; search; filters; list + day / week / month calendar; archive

### Phase 07 — 8/8 marked Done
- [x] **R11.2** — Chair names, numbers, order; fixed or changing worker; free / busy / break / out of service
- [x] **R11.4** — Appointment priority; drag and drop; skip to end; move chairs; cancel with reason
- [x] **R11.5** — Service timer; edit services before invoice; several workers; pay now or later
- [x] **R11.8** — Wait limit and auto close with manual control; queue per branch; warn on open items at close

### Phase 08 — 15/16 marked Done
- [x] **R12.1** — Dashboard and section grid (sales, invoices, accounts, cash, expenses, customers, services, products, drinks, staff, salaries, attendance, stock, purchases, suppliers, queue, appointments, loyalty, reports, log, settings)
- [x] **R12.2** — Global search, favourites, own layout, sidebar
- [x] **R13.2** — Customer file: visits, invoices, services, debts, reviews
- [x] **R13.4** — Points and rewards, customisable
- [x] **R13.5** — Service categories, options, bundles, price per worker
- [x] **R13.6** — Optional manual cost; no supplies consumption
- [x] **R26.1** — Shop roles: owner, manager, cashier, barber, accountant, custom
- [x] **R26.2** — Platform roles: super admin, admin, support, accountant, marketing, custom
- [ ] **R26.3** — Admin 2FA required; re-check for sensitive actions
- [x] **R26.4** — Protected audit log (who, when, action, before / after)

### Phase 11 — 10/10 marked Done
- [x] **R18.3** — Barcode, units and conversions, variants, prices per branch
- [x] **R18.4** — Stock down on sale, up on receipt; no selling below zero; minimum alert; expiry; damaged / lost
- [x] **R18.5** — Several warehouses
- [x] **R18.6** — Purchase orders, partial receipt, shipping on cost, returns, attachments
- [x] **R18.7** — Supplier record, statements, payments
- [x] **R18.8** — Stock count with owner approval
- [x] **R18.9** — Branch stock transfers, central buying
- [x] **R18.10** — Moving weighted average cost; reports; labels

### Phase 12 — 14/14 marked Done
- [x] **R19.1** — Manual payment only: InstaPay, Vodafone Cash, bank transfer; details set by admin
- [x] **R19.1 follow-up (2026-12-15)** — Sender phone and screenshot only; no reference input (`PayNow` sends `p_ref: ''`; legacy references kept). Live.
- [x] **R19.3** — **7-day temporary activation on proof**, once only, locked if not confirmed
- [x] **R19.7** — 7-day grace after a paid period; then lock all but renewal and support; data kept
- [x] **R19.8** — Launch offer: Dec 2026 + Jan 2027 free for pre-launch shops, Feb 2027 50 %, after launch 1st month free and 2nd half price; dates from admin settings
- [x] **R19.9** — Upgrade now at the price difference; downgrade at period end; keep locked data readable
- [x] **R19.10** — Block downgrade until active workers fit the new limit
- [x] **R19.11** — Payment history, invoices PDF, e-mail; manual refund logged
- [x] **R20.1** — Business only; one branch included; extra branches billed, synced to the main period
- [x] **R20.2** — Each branch has its own data; central management; branch managers
- [x] **R20.3** — Move staff and stock between branches keeping history; pause; archive

### Phase 13 — 10/10 marked Done
- [x] **R21.5** — Code, link, QR, image, PDF, print; log of accepted / pending / refused
- [x] **R21.9** — Campaigns with budget and stats
- [x] **R21.10** — Stop self-referral, duplicates and fakes; review suspicious ones

### Phase 14 — 20/20 marked Done
- **R24.1** — Cancelled by owner 2026-12-13; support chatbot removed in #417 (`2bd6271`), website FAQ retained.
- **R24.2** — Cancelled with support chatbot; admin bot UI removed in #417 (`2bd6271`), historical records preserved.
- [x] **R24.3** — Direct WhatsApp and e-mail; support details editable

### Phase 15 — 16/24 marked Done
- [x] **R25.1** — Separate responsive admin; shops, customers, plans, subscriptions, payments, codes, bookings, reviews
- [x] **R25.2** — Numbers, charts and reports; export PDF / Excel / CSV
- [x] **R25.3** — Edit data, status, plan, limits; suspend / restore with a reason; separate visibility switch
- [x] **R25.4** — Featured shops with dates and order
- [x] **R25.5** — Logged, time-limited support session into a shop
- [x] **R25.6** — Feature flags; areas; banners; policy versions with re-consent; maintenance mode
- [x] **R25.7** — Notifications to groups, scheduled; bilingual templates
- [x] **R25.8** — Support tickets
- [x] **R27.4** — Rate limits and OTP protection; never reveal whether an account exists
- [x] **R27.7** — Transactions, idempotency, no double bookings / commissions
- [ ] **R27.8** — Tests only on staging; no destructive tests on production
- [x] **R28.1** — Remove dead code and unused libraries after checking every use
- [ ] **R28.2** — Remove unsuitable logs and test data before launch
- [x] **R29.1** — Measure before and after; lazy loading; pagination; indexes
- [x] **R29.2** — Service worker, install, update, offline drafts only
- [ ] **R30.1** — Daily backups; tested restore; rollback plan (deferred by the owner 2026-12-05: no paid Supabase for now)
- [x] **R31.1** — Unit / integration / E2E / security / money tests on separate data, per plan
- [ ] **R31.2** — No release before tests pass, critical holes fixed, staging ready, rollback plan, owner's yes

## Per-change evidence
For each ID record branch, commit, changed files, actual test command and outcome, DB migration ID and application verification, UI check, known limitations, deployment state. Never mark Done solely because build or a PR succeeds. Follow the current owner authorization and repository release gates.

## Owner update — 2026-12-02

Owner update: verify and deploy NEW-02/04, then reconcile NEW-01/03 and proceed through NEW-05–09. See the master register for subrequirements and evidence.

R9.6: plan selection and the account-scoped name and area draft are combined. NEW-05: Google identity and hosted configuration still require verification.

R10.13 and R11.5: PR #174 adds deferred checkout across dates and separates completion from revenue. Migration 256 is applied, Railway reported success, and isolated browser and read-only production checks passed.

R10.14 and R10.3 shipped in #168 and #169. R10.6 shipped in #170. R10.10 shipped in #172. Next: historical deferred invoices and separate service/payment state (R10.13).

## Release 2.0

Follow [the current execution order](plan.md) and [per-decision acceptance checks](IMPLEMENTATION_STATUS.md) for the 2.0 scope (now 92 decisions). Decision 46 is implemented and tested on the review branch. The next part addresses queue entitlement and preserving existing appointments. The checklist above records the preceding plan.


## Barber Smart Home — approved 2026-12-12

Follow [the approved package plan](BARBER_SMART_HOME_PLAN.md); one package per PR, with exact-head CI and deployed verification before checking a package complete.

- [x] A — Premium system dashboard (#364): responsive Bento, real operational counters, upcoming appointments, chair states and alerts; merged and included in current staging and production deployments.
- [x] B — Basic/Startup Home summary and System Only marketplace isolation (#384): merged as `08feb838`; PR and main CI passed (821 unit tests, 56 E2E); Staging and Production deployments both SUCCESS on the same SHA.
- [x] C — Home card/module personalization (#388, security follow-up #389): merged, exact-head/main CI #49043877988 passed (87 Vitest files / 825 tests, 57 E2E, TypeScript, lint, audit, build); migrations `20261212224957_barber_home_modules.sql` and `20261213000100_home_module_helper_search_path.sql` applied in both databases; Railway Staging `e3132460` and Production `677086be` SUCCESS/Online on `923c015`.
- [x] D — Booking timeline and authorized booking actions (PR `#391`): Cairo timezone schedule/countdown, real status & arrival pills, assigned staff, permission/state-gated actions, migration `20261213005200_barber_home_timeline.sql`, unit/DB/E2E tests; merged, migration present in both environments, application included in the live Staging and Production app tree. See current Railway status in `MASTER_EXECUTION_TRACKER.md`.
- [ ] E — Business growth and insights from real authorized data.
- [ ] F — Cross-plan/role, responsive, RTL/LTR, theme, accessibility and release verification.

Historical staging-only follow-up (pre-existing, not caused by Package B): `account_deletions_due` cron logged `Invalid API key`. The staging Supabase service-role configuration was corrected on 2026-12-13 and synthetic scheduled-deletion checks passed; details are in `AI_CONTINUE_PROMPT.md`.

## Admin Dashboard 3.0 — registered 2026-12-12

Starts after the gate in [ADMIN_3_MASTER_PLAN.md](../ADMIN_3_MASTER_PLAN.md) (refactor plan, A3.1, the owner's money rules for A3.6 / A3.7). One part per PR, database first.

- [x] A3.1 critical fixes verified on staging and production (2026-12-14: read-only catalog check, 223/223 migrations in both; table in ADMIN_3_MASTER_PLAN.md)
- [x] A3.3 public Shop ID from 1000 (`shops.shop_code`, migration `20261214041803_shop_public_code.sql`)
- [x] A3.4 Shop ID shown and searchable (part 1: shop page, search, admin; part 2: bookings, ticket, share, receipts, admin details, support; 2026-12-14)
- [x] A3.2 admin responsive 320 – 1920 px, RTL / LTR, light / dark
- [x] A3.9 admin home periods and comparison (#460 `e0c4598`; migration on Staging + Production 2026-12-15)
- [x] A3.10 real statistics and revenue separation (#473, #477; both migrations live on Staging + Production, `33a0fff`, 2026-12-15)
- [x] A3.8 shops page and Shop Profile 360° (360° tabs 2026-12-14; table, bulk actions, export, confirm sheet 2026-12-15; no migration)
- [x] A3.5 admin adds a shop, owner linked by phone proof (2026-12-15, migration `20261215001651_admin_shop_drafts.sql`; release pending)
- [x] A3.6 the admin records an outside payment (`20261216130000_admin_outside_payment.sql`, #566): applied on Staging and Production, live
- [x] A3.7 free days, shop discount and refund choice (2026-12-15), admin-recorded renewal (2026-12-16): applied on Staging and Production, live
- [x] A3.11 cards (#493), KPI drill-downs and mobile (#523), CSV / Excel / PDF: live

## December 12 development plan

- [ ] MD-01. Finish staging database backup/restore verification.
- [ ] MD-02. Review the shared account implementation, native validation, and release gate.
- [ ] MD-03–15. Follow the [implementation order](../IMPLEMENTATION_PLAN.md#marketing-and-account-development).

## Admin OS 4.0 — 2026-12-14

Owner approved EHLAQLY ADMIN OS 4.0 on 2026-12-14; see `docs/ADMIN_DASHBOARD.md`. First candidate A4-01/A4-02: preserve #books and books permission, label السيستم, Cairo date presets, guard expense input and concurrent clicks; isolated E2E added. No new financial ledger or schema, no live financial writes; CI and release pending. Server-side idempotency, manual revenue, treasuries, accounting reconciliation and advanced metrics remain subsequent phases.

- [ ] Landing 3.0 (owner 2026-12-14): LP3-01 … LP3-11 in [`LANDING_PAGE_V3_PLAN.md`](../LANDING_PAGE_V3_PLAN.md); §6 decisions 1–4 taken 2026-12-18, 5–7 (Meta Pixel, OG image, MEDIA ZONE catalog) open.


## Unified Smart Login 2.0
- [x] Mobile-first customer entry: live on Production (2026-12-18). **Unified Smart Login 2.0 (owner approved 2026-12-15; live on Production: `GET /api/auth/unified-phone` → enabled, login screen checked 2026-12-18; Staging stays off, no message keys):** Customer mobile-first entry, one existing signup OTP, verified existing customer sign-in without changing password, new verified registration after name/terms, guest browsing without credentials, existing Google and legacy fallback. Shared booking sheet preserves its existing onIn and return path. Runtime flag `UNIFIED_PHONE_LOGIN=1` is OFF unless explicitly set; require OTP_SECRET and outbound OTP enabled. Admin/barber, unverified phones, enrolled MFA and retired/suspended accounts remain on existing paths; never recreate or merge old identities. No SQL migrations. New proof HMAC, expiry, nonce/one-use rate limit and role/phone eligibility tests included. Full CI, real staging OTP/MFA/session/registration/concurrency and booking draft acceptance pending; do not enable production or mark #356 resolved. No OTP messages sent by this coding session.



- [x] Unified phone entry follow-up: account type selector (#489), password-first sign-in (#519) and role routing: live.


**2026-12-15 — A4-02/A4-03 simple finance workspace (candidate):** split `#books` into summary, expenses, treasuries, pending invoices and reports; preserve server RPCs, financial definitions, permission checks and export scope. Expense drafts survive section switching; treasury report uses the exact selected dates. Mobile E2E fixtures updated for navigation and existing financial safeguards. No migration. CI, merge and live acceptance pending; no live financial data changed.


**2026-12-15 — #522 admin mobile and KPI navigation (candidate):** mobile header no longer sticky below desktop width; compact cards/search/touch navigation, all 11 overview KPI destinations (permission checked), current pending amount and actionable review-only screen from the same existing RPC, existing confirm/reject/receipt flow preserved, paid history dates and booking source/status/range, shop snapshot filters and browser hash/back/refresh. E2E extends `admin-stats-money` with a synthetic 2900 EGP payment, real tap and review screen. No SQL, live writes or pricing changes. Not locally tested (GitHub DNS unavailable), CI/merge/deploy/device verification pending. Exact count reconciliation still open: capped shop/customer lists, test-shop exclusion in booking history, period-issued pending invoices versus global review queue, shop sales, region/chart/ops/marketing drill-downs and all top-header actions. Customer card currently opens existing customer search, not a paginated customer list. Keep #522 open until these and live mobile acceptance are verified.

- [ ] AC-01–07: central admin control; approved scope and current evidence in [تحكم الادمن](تحكم الادمن.md). AC-01 code under validation; no release yet.
