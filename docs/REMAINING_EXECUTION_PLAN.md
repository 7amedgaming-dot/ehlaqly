# Remaining execution plan — 2026-12-02
Baseline: [`093e94c`](https://github.com/mediazone2025-web/ehlaqly/commit/093e94cfe93e4bbdbd56bed5665e2082934da28e). Master register: **138/220 Done (62.7%), 82 To do**. Phases 09 and 10 are complete in the register. Phase 11 is 5/10. See the [tracker](PROGRESS_TRACKER.md) for GitHub evidence and the remaining release checks.

## Execution order
1. Use the verified GitHub Actions runs at `4214c16`, `1493b42` and `4264358`, plus the [catalog variants run](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46797368619). The repository records migration ledger coverage through `…201`. Recheck branch policy and any fresh production evidence through an authorized operator when needed.
2. Continue Phase 11 with expiry, warehouse balances, and remaining reports and labels. #142 completed purchase orders, partial receipts, returns, attachments and supplier statements. Coordinate branch pricing and transfers with Phase 12.
3. Phase 12: subscriptions, payments, branch isolation and branch billing; then finish cross-branch inventory and prices.
4. Complete 13–14 (referrals, FAQ), then reconcile 01–08 remaining requirements.
5. Complete 15, regression, staging, restore drill and release readiness review. Escalate risks requiring a backup before a destructive operation; do not run such operations on production.
   
## Phase 11 work packages and acceptance criteria
Existing foundations include `shop_items`, `stock_moves`, `shop_item_stock`, `acc_purchases` and `acc_suppliers`. `4214c16` adds pack-aware catalog and movements (R18.3/R18.4 partial). [#138](https://github.com/mediazone2025-web/ehlaqly/pull/138) closes R18.8 and advances R18.6/R18.10 with freight allocation, receipt retry, weighted-average cost and stock valuation. `bba469a` adds separate SKUs for product variants (R18.3 remains open for branch pricing). Inspect current definitions and regression tests before extending them.
| Package | Requirements | Acceptance |
|---|---|---|
| 11A catalog & stock invariants | R18.3, R18.4 | Preserve item IDs and historical receipts; explicit positive conversion factors, unique barcode scope and regression for variant SKUs; no negative stock under concurrent checkout; low stock, expiry, damage/loss tests |
| 11B warehouses and purchase receipts | R18.5, regression for R18.6/R18.7 | Scoped warehouse balances; partial receipt idempotency; supplier balances reconcile, freight allocation and return reversals; unauthorized cross-shop access fails |
| 11C inventory costing, reports and labels | R18.10 (partial), regression for R18.8 | Keep owner approval and stock history covered. Complete reports and label printing. Verify rounding and zero-stock behavior, independent PostgreSQL concurrency, and signed-in owner UI in an authorized environment |
| 11D branch integration | R18.9 and branch-specific parts of R18.3 | Depends on R20.1–R20.3; explicit source/destination authorization, transactional transfer and history. Do not mark completed before branch integration is tested. |
   
Test every path in isolated PostgreSQL/PGlite as appropriate, plus browser integration; test duplicate retries, negative quantities, concurrent sales, purchase returns, rounding, branch/tenant isolation and plan restrictions. Keep no supplies-consumption feature (R18.1). No destructive production tests. Preserve original invoice amounts and reversals. No schema migration is provided by this document.

## Full remaining requirement checklist (82)
### Phase 01 — 5 pending (9/14 marked Done)
- [ ] **R3.4** — One set of design tokens and shared components (fonts, buttons, icons, cards, radii, spacing)
- [ ] **R3.5** — Arabic and English, RTL / LTR
- [ ] **R3.8** — Responsive on phone, tablet and computer; safe areas; navigation never covers content
- [ ] **R3.9** — Loading, empty and error states on every screen
- [ ] **R3.10** — Accessibility and keyboard use

### Phase 02 — 8 pending (8/16 marked Done)
- [ ] **R5.5** — Basic: platform visibility and manual accept only; no money system, staff, stock or chairs
- [ ] **R5.7** — Business: everything in Pro; one branch included; extra branches 1,000 / 10,000 EGP each
- [ ] **R5.8** — One server-side entitlements system (not just hidden buttons)
- [ ] **R5.11** — Lucide icons and colours per plan
- [ ] **R6.2** — Floating glassmorphism bar, clear labels, highlight «بيع», the active page and the request count
- [ ] **R6.3** — Sidebar on computers
- [ ] **R6.4** — Remember the last page, scroll position and drafts
- [ ] **R6.5** — Branch management only inside the system

### Phase 03 — 3 pending (6/9 marked Done)
- [ ] **R7.3** — Sales of services, products and drinks; expenses, profit, debts, cash
- [ ] **R7.4** — Shortcuts: add invoice, expense, booking
- [ ] **R7.5** — Reorder / hide cards per user and permission

### Phase 04 — 4 pending (8/12 marked Done)
- [ ] **R8.2** — Owner and shop data on one screen; edit name, address, photos, cover and their order
- [ ] **R8.6** — Customise cards and navigation without changing brand colours; synced per user; reset
- [ ] **R8.9** — Small «محتاج مساعدة؟» next to «تابعنا», opening WhatsApp / e-mail / chatbot / guide / videos
- [ ] **R8.12** — Delete account with confirmation, review and a recovery period

### Phase 05 — 4 pending (13/17 marked Done)
- [ ] **R9.5** — Ehlaqly name and logo on Google sign-in; own auth domain; safe redirect URLs
- [ ] **R9.6** — Quick sign-up: shop name + phone, then plan, then finish later with autosave
- [ ] **R9.10** — No booking without a valid price or time
- [ ] **R9.15** — Ready product and drink lists

### Phase 06 — 5 pending (12/17 marked Done)
- [ ] **R10.3** — Several people and services; a service and barber per person
- [ ] **R10.6** — Basic manual only; Pro / Business manual or auto; System internal manual
- [ ] **R10.10** — Barber cancels with a reason; customer cancels before service; call and WhatsApp
- [ ] **R10.13** — Basic «تم تقديم الخدمة»; Pro / Business finish + invoice now or later
- [ ] **R10.14** — Tabs new / confirmed / done / cancelled; search; filters; list + day / week / month calendar; archive

### Phase 07 — 4 pending (4/8 marked Done)
- [ ] **R11.2** — Chair names, numbers, order; fixed or changing worker; free / busy / break / out of service
- [ ] **R11.4** — Appointment priority; drag and drop; skip to end; move chairs; cancel with reason
- [ ] **R11.5** — Service timer; edit services before invoice; several workers; pay now or later
- [ ] **R11.8** — Wait limit and auto close with manual control; queue per branch; warn on open items at close

### Phase 08 — 10 pending (6/16 marked Done)
- [ ] **R12.1** — Dashboard and section grid (sales, invoices, accounts, cash, expenses, customers, services, products, drinks, staff, salaries, attendance, stock, purchases, suppliers, queue, appointments, loyalty, reports, log, settings)
- [ ] **R12.2** — Global search, favourites, own layout, sidebar
- [ ] **R13.2** — Customer file: visits, invoices, services, debts, reviews
- [ ] **R13.4** — Points and rewards, customisable
- [ ] **R13.5** — Service categories, options, bundles, price per worker
- [ ] **R13.6** — Optional manual cost; no supplies consumption
- [ ] **R26.1** — Shop roles: owner, manager, cashier, barber, accountant, custom
- [ ] **R26.2** — Platform roles: super admin, admin, support, accountant, marketing, custom
- [ ] **R26.3** — Admin 2FA required; re-check for sensitive actions
- [ ] **R26.4** — Protected audit log (who, when, action, before / after)

### Phase 11 — 5 pending (5/10 marked Done)
- [ ] **R18.3** — Barcode, units and conversions, variants, prices per branch
- [ ] **R18.4** — Stock down on sale, up on receipt; no selling below zero; minimum alert; expiry; damaged / lost
- [ ] **R18.5** — Several warehouses
- [ ] **R18.9** — Branch stock transfers, central buying
- [ ] **R18.10** — Moving weighted average cost; reports; labels

### Phase 12 — 10 pending (4/14 marked Done)
- [ ] **R19.1** — Manual payment only: InstaPay, Vodafone Cash, bank transfer; details set by admin
- [ ] **R19.3** — **7-day temporary activation on proof**, once only, locked if not confirmed
- [ ] **R19.7** — 7-day grace after a paid period; then lock all but renewal and support; data kept
- [ ] **R19.8** — Launch offer: Dec 2026 + Jan 2027 free for pre-launch shops, Feb 2027 50 %, after launch 1st month free and 2nd half price; dates from admin settings
- [ ] **R19.9** — Upgrade now at the price difference; downgrade at period end; keep locked data readable
- [ ] **R19.10** — Block downgrade until active workers fit the new limit
- [ ] **R19.11** — Payment history, invoices PDF, e-mail; manual refund logged
- [ ] **R20.1** — Business only; one branch included; extra branches billed, synced to the main period
- [ ] **R20.2** — Each branch has its own data; central management; branch managers
- [ ] **R20.3** — Move staff and stock between branches keeping history; pause; archive

### Phase 13 — 3 pending (7/10 marked Done)
- [ ] **R21.5** — Code, link, QR, image, PDF, print; log of accepted / pending / refused
- [ ] **R21.9** — Campaigns with budget and stats
- [ ] **R21.10** — Stop self-referral, duplicates and fakes; review suspicious ones

### Phase 14 — 3 pending (17/20 marked Done)
- [ ] **R24.1** — FAQ bot with no AI, by section, per user type and plan
- [ ] **R24.2** — Admin edits FAQ in Arabic and English
- [ ] **R24.3** — WhatsApp and e-mail fallback; support details editable

### Phase 15 — 18 pending (6/24 marked Done)
- [ ] **R25.1** — Separate responsive admin; shops, customers, plans, subscriptions, payments, codes, bookings, reviews
- [ ] **R25.2** — Numbers, charts and reports; export PDF / Excel / CSV
- [ ] **R25.3** — Edit data, status, plan, limits; suspend / restore with a reason; separate visibility switch
- [ ] **R25.4** — Featured shops with dates and order
- [ ] **R25.5** — Logged, time-limited support session into a shop
- [ ] **R25.6** — Feature flags; areas; banners; policy versions with re-consent; maintenance mode
- [ ] **R25.7** — Notifications to groups, scheduled; bilingual templates
- [ ] **R25.8** — Support tickets
- [ ] **R27.4** — Rate limits and OTP protection; never reveal whether an account exists
- [ ] **R27.7** — Transactions, idempotency, no double bookings / commissions
- [ ] **R27.8** — Tests only on staging; no destructive tests on production
- [ ] **R28.1** — Remove dead code and unused libraries after checking every use
- [ ] **R28.2** — Remove unsuitable logs and test data before launch
- [ ] **R29.1** — Measure before and after; lazy loading; pagination; indexes
- [ ] **R29.2** — Service worker, install, update, offline drafts only
- [ ] **R30.1** — Daily backups; tested restore; rollback plan
- [ ] **R31.1** — Unit / integration / E2E / security / money tests on separate data, per plan
- [ ] **R31.2** — No release before tests pass, critical holes fixed, staging ready, rollback plan, owner's yes

## Open implementation work in review

[#140](https://github.com/mediazone2025-web/ehlaqly/pull/140) proposes named platform roles, MFA and privileged audit logging under R26.2–R26.4 and S-06. Custom roles remain outside its scope. Keep the requirement counts tied to `main`. Replace the shared migration timestamp `20261212000202` with a unique timestamp after #142's `…210`, confirm the integrated checks and plan owner MFA enrollment and verification separately.

- [#143](https://github.com/mediazone2025-web/ehlaqly/pull/143) adds feature flags and maintenance mode under R25.6, with areas, banners and policy re-consent remaining. It depends on #140. Its Actions run failed on the duplicate migration timestamp. See the [tracker](PROGRESS_TRACKER.md) for migration sequencing.

## Per-change evidence
For each ID record branch, commit, changed files, actual test command and outcome, DB migration ID and application verification, UI check, known limitations, deployment state. Never mark Done solely because build or a PR succeeds. Follow the current owner authorization and repository release gates.
