> 2026-12-20 · Phase 01 · R3.6 / R6.2 · #652 released at 0dc3fef. Follow-up implements light glass defaults, customer cards, and searchable desk with compact figures. Phase counts unchanged. See prefs-default, area-city, unified-account and smart-home tests.

> 2026-12-16 · Phase 12 · #501 / #368. Commercial 2 and 3 complete (100% each). #578 (5ece26b) CI 49892305671, migration 20261216195639 applied Staging → backup 49893686329 → Production. Exact profit and posting verified under rollback on Staging. Signed-in Staging browser acceptance with seed accounts and billing RPCs routed through a rolled-back transaction for a temporary new paid shop: mobile proof and balance refresh, desktop upgrade and renewal. No real money, persisted test shops or legacy changes. Commercial 7 at 85% pending release of 20261216201428. Owner approved Q-06/Q-07. Server catalog, owner, marketing and payment panels, paid badge and separate sponsored slot. Next: CI, Staging, backup, Production, acceptance.

> 2026-12-16 · Phase 12 · R19/R20 · #501 / #368. #572 released at 5c88cd6, including #562 and #565. CI 49887013287 (667f10a) and 49888109240 (main) passed. Staging → encrypted backup 49888331433 → Railway Production 7ce62556. Both environments returned 200 on /api/health, /barbers and /barber. Local tsc, migration order, lint (warnings only), build, 917 tests and 6 checkout cases at each of desktop and mobile passed. QuotaAddon refreshes on focus or request. Subscribe ignores stale coupon replies. Staging SQL rehearsal using owner/admin contexts and a temporary new shop verified all 6 add-on invoice amounts, transfer proof, one grant after repeated approval, alerts at 70/90/100, no overrun or rollover, renewal and upgrade. Rolled back and confirmed the shop was gone. No real transfer or legacy edits. Signed-in acceptance and ledger work completed with #578.

> 2026-12-16 · #368 · Subscription screen layout: plan cards first (the chosen card opens with its limits and features; decision 59's question is its subtitle; the separate picker and comparison table are gone), then payment with numbered steps (method → receiving number/link → exact amount → sender phone + screenshot), the coupon folded at the bottom of payment, and the whole invite section (ReferralPanel + ReferralCard with QR/print) moved from the top of the shop tab to the bottom of the subscription page. No server, price or payment-rule change.

> 2026-12-16 · Phase 12 · #501. Trial plan choice and my_shops follow enrollment (migration 20261216052317): an enrolled trial shop picks among the selected offers, and my_shops shows tier, limit and auto-accept from plan_for_shop. Remaining direct plans readers reviewed (names only). Launch readiness items 3 and 4 done; left: app wording/screens (#368), signed-in Staging walkthrough, owner approval.

> 2026-12-16 · Phase 12 · #501. Upgrade/downgrade order follows the shop's catalog (migration 20261216052055): subscription_v2.plan_rank uses the selected offer's sort for enrolled shops (startup 1, start 2, plus 3, pro 4, chain 5) and plans.sort otherwise; plan_change_quote and require_downgrade_staff_limit use it. Launch readiness item 2 done.

> 2026-12-16 · Phase 12 · #501. Business includes main + 2 branches for enrolled shops (migration 20261216051757): subscription_v2.included_branch_ids picks the oldest active branches covered by the paid version or selected offer; branch_fee_lines skips them and effective_subscription does not cap them at branch_paid_until. Legacy shops get an empty list, so their branch fees are unchanged. Launch readiness item 1 done.
> 2026-12-16 · Phase 12 · #501. V2 launch SQL prepared, not applied: supabase/launch/subscription_v2_new_shops_launch.sql (outside migrations). The PGlite launch simulation passes: existing shops are unchanged, and a new shop is enrolled at the approved prices. Readiness gaps are listed in SUBSCRIPTION_V2_NEW_SHOPS_ONLY.md «Launch readiness»: Business 3 included shops, V2 plan rank, trial plan choice, other direct plans readers, app wording/screens, owner approval.

> 2026-12-16 · Phase 12 · #501. #555 released (Staging, backup 49722203685, Production; plans hash unchanged, 0 quote diffs). plans_public now follows enrollment (migration 20261216045849): the owner of an enrolled shop sees the selected V2 offers with the shop's own quotes; visitors see V2 offers only after enrollment of new shops is launched; everyone else keeps the exact legacy catalog. Still open: plans rows for V2-only keys (startup, plus) and offer selection in the launch migration, admin views, signup UI review.

> 2026-12-16 · Phase 12 · #501. V2 terms now come from the selected immutable offer (migration 20261216044716). For an enrolled shop, quotes, first-checkout invoice versions and trial limits read offer_versions -> plan_versions; the public plans row is never compared or changed, so legacy shops keep today's catalog and an admin price edit cannot reprice V2. Enrollment still locked OFF. Still open: rows for V2-only keys (startup, plus) under the plans foreign keys, a catalog filtered by enrollment (plans_public, signup), admin views and the launch migration.

> 2026-12-16 · Phase 12 · R19/R20 · #501. Billing paths now route by shop enrollment, not the global switch (migration 20261216041724). Quotes, checkout, renewals, settlement versions, paid periods, staff limits, quota, add-on orders and booking capacity call subscription_v2.is_v2_shop(billing root). A shop without a marker stays legacy even if v2_enabled were turned on. Enrollment remains locked OFF, so no live behaviour changes. Still open before launch: public signup catalog for new shops, admin views, transition notices and the launch migration.

> 2026-12-16 · Commercial 5/6 · Q-08. Marketing catalog 95%, orders 95%. Owner browser fixture covers ordering, WhatsApp URL and refresh. Staging rollback verified owner order, admin approval and documented manual refund. No cash moved. Prior #549 live at 058feed, database guard verified 0/73 enrolled. Owner confirmed Q-01, Q-03 and Q-04, see commercial register.

> 2026-12-16 · Phase 12 · #501. Staging rollback suite 4/4 passed (invoice, offer, paid period, quota). The old invoice check compared current pending counts with historical snapshots. Three void snapshots and zero pending invoices reproduced the false failure. Match pending invoices by ID and verify add-on shop and amount separately. No historical data was removed.
>
> Production 284cced (#547, #548) verified after backup 49711071098 and Staging 49712216290. Six migrations applied atomically with unchanged shop, plan, subscription and invoice fingerprints. No pending SQL through 20261216000501. Railway ba8cd980-6a97-4e40-810c-44ce3707bdae succeeded, 11 public routes returned 200. #549 merged as 058feed. Two PostgreSQL 17.12 sessions tested both lock orders on an isolated fixture. Enrollment and V2 remain OFF (0/6 plans activated).

**New-account order — owner decision 2026-12-15:** a new account asks, in this order, for account type, name, phone, password and password repeat (plus the terms tick), then the WhatsApp code. This replaces "after OTP, name + type" for new accounts. `UnifiedPhoneEntry.tsx` has a «حساب جديد» form (welcome, phone step, the password screen's tab and `mode=signup` links) that uses the existing `/api/otp/send` + `/api/account`. A number with no account that came through phone sign-in fills the same form after its code, with no second code; `/api/auth/unified-phone` `register` now takes that password. Phone sign-in for existing accounts is unchanged. The older form stays only for when codes are off or reversed. No migration. Released to production on `3ce5204` (#489). Follow-up: a number confirmed only by a «دخول سريع» guest used to get the legacy answer (409) from phone sign-in; `/api/auth/unified-phone` now uses the shared `phoneOwner`, so the person makes the account and the guest's bookings move to it (`mergeGuests`) before the number is marked verified.

**Unified entry storyboard — 2026-12-15:** #472 merged and production SUCCESS on `bfa2b3b`, CI/WebKit successful; owner still saw legacy UI. UI selection depended on async OTP capability and explicit mode links, so unavailable OTP or mode=signin could restore old screens. Candidate renders unified welcome immediately, with separate phone/OTP/name + role steps, original blue logo/theme, six visual OTP cells and native keyboard; keeps Google, guest browsing and explicit legacy/recovery/linking. OTP server capability stays enforced before paid sends; no bypass or provider config changes. Direct live browser access unavailable; production OTP acceptance unverified. CI and deploy pending.

**Unified Login account type — owner decision 2026-12-15:** after OTP, only new accounts choose «حساب عادي (زبون)» or «حساب حلاق» beside name/consent. Verified existing customer/barber accounts follow the server profile role; admin, suspended, deleted, unverified and enrolled MFA accounts retain legacy handling. New barber signup still goes through existing Gmail/phone and shop registration gates; role alone grants no shop membership. Booking sheet sends barber accounts to /barber without confirming a customer booking. Guest and Google unchanged. Prior #470 is merged and Railway Production SUCCESS on `2b1115e`; owner requested skipping real OTP acceptance, which remains unverified. This follow-up is candidate only, CI pending, no migrations or production data changed. Other open Admin PR #471 is independent; do not merge on a stale base.

**Unified Smart Login 2.0 (owner approved 2026-12-15; live on Production: `GET /api/auth/unified-phone` → enabled, login screen checked 2026-12-18; Staging stays off, no message keys):** Customer mobile-first entry, one existing signup OTP, verified existing customer sign-in without changing password, new verified registration after name/terms, guest browsing without credentials, existing Google and legacy fallback. Shared booking sheet preserves its existing onIn and return path. Runtime flag `UNIFIED_PHONE_LOGIN=1` is OFF unless explicitly set; require OTP_SECRET and outbound OTP enabled. Admin/barber, unverified phones, enrolled MFA and retired/suspended accounts remain on existing paths; never recreate or merge old identities. No SQL migrations. New proof HMAC, expiry, nonce/one-use rate limit and role/phone eligibility tests included. Full CI, real staging OTP/MFA/session/registration/concurrency and booking draft acceptance pending; do not enable production or mark #356 resolved. No OTP messages sent by this coding session.

# Progress tracker

> 2026-12-16 · Phase 12 · R19/R20 · #501 / #547. Owner confirmed [new shops only](SUBSCRIPTION_V2_NEW_SHOPS_ONLY.md). All earlier instructions to migrate existing shops are withdrawn. 2026-12-16 · R19/R20 · #501. Guard #547 merged. New-shop enrollment migration 20261216033824 and PGlite regression added. Enrollment remains OFF. 0 of 6 new plans publicly activated (0%). No change to overall completion. Admin #527 empty state merged in #548. No full requirement closed.

> **Current release checkpoint (2026-12-13 14:40 Cairo):** Hero backdrop #403, install/SEO #404, actual product screens #405, and Smart Home D (#391) are present in the Railway Staging and Production application tree at `60126cc7cd364e1d98adf3ba79e122d4fac9b981`. Canonical main is docs-only `adc993310b22a598a12e6a914ca3fa3c4f3d1390`; CI `49109904812` succeeded. Both custom DB ledgers include all 223 repository migrations through Smart Home D; Staging preserves one extra historical entry. Smart Home E/F and other project blockers remain. The historical phase counts below have not yet been reconciled against all recent work and must not be read as current launch certification.

> **Staging is the very last item of every plan** (owner's decision, 2026-12-02): a staging environment, backups with a tested restore, and the rollback plan come after all the other work, right before launch. Until then every phase goes through its own PR, one at a time, then migrations are applied from `main` (`AGENTS.md` §3).

One line per phase of the master plan. Requirement-level status lives in [`MASTER_REQUIREMENTS.md`](../MASTER_REQUIREMENTS.md).
Status words: Pending / In Progress / Implemented / Tested / Blocked. Nothing counts as done without tests.

Reconciled on 2026-12-05 against the master register. Original scope has 208/220 marked done and 12 open (one of them blocked on the owner). Owner updates NEW-01 through NEW-08 are tracked separately, with their individual verification status in the register. NEW-09 is deferred.

## Step 1 — audit and register

| Item | Status | Evidence |
|---|---|---|
| Read the master plan (sections 3–31) | Implemented | this PR |
| Audit the code against every section | Implemented | `MASTER_REQUIREMENTS.md` |
| Conflicts list for the owner (C-00 … C-16) | Implemented | `MASTER_REQUIREMENTS.md`, "Conflicts" |
| Critical security list (S-01 … S-06) | Implemented | `MASTER_REQUIREMENTS.md`, "Security findings" |
| Owner's decisions on conflicts | Implemented | "the plan wins" (#105); C-09 narrowed by the owner. `IMPLEMENTATION_PLAN.md`, "Decisions" |
| Freeze lifted or plan narrowed (C-00) | Implemented | #105; the freeze section was removed from `AGENTS.md` (#153) |
| Fix S-01 OTP attempts race (with a failing test first) | Implemented | `src/lib/server/otp-check.test.ts` failed on the old code (10 parallel guesses compared), passes now |
| Fix S-02 rate limits on code-check routes | Implemented | `src/app/api/password/reset/route.ts`, `src/app/api/phone/link/route.ts` |
| Fix S-03 failed tries across codes | Implemented | `TRIES_PER_DAY` in `src/lib/server/otp.ts`; 3 a day (#106) |
| Fix S-04 upload type from the bytes | Implemented | #102, `src/app/api/shop-photo/route.ts` |
| Staging environment (S-05) | Moved to the end | last step before launch (owner's decision, 2026-12-02); needs the owner's Railway / Supabase accounts |
| Backup and restore check | Pending | needs the owner's Supabase plan details |

## Phases

| Phase | Name | Status | Done / Pending / Blocked | Merged | Open PRs | Waiting on |
|---|---|---|---|---|---|---|
| 01 | Design and identity | ✅ Done (2026-12-02) | 14 / 0 / 0 | #104, #107, #109, #150 | — | — |
| 02 | Navigation and plans | ✅ Done (2026-12-02) | 16 / 0 / 0 | #111, #112, #151, phase 12 parts 7 and 9 | — | — |
| 03 | Home and dashboard | In Progress (Smart Home F acceptance pending) | 9 / 0 / 0 | #124, #152, #388, #389, #391, #410, #412, #414 | — | Smart Home F measured performance and authenticated/device acceptance |
| 04 | More and settings | ✅ Done (2026-12-02) | 12 / 0 / 0 | #121, #123, #129, phase 04 PR | — | — |
| 05 | Auth and onboarding | In Progress (waits for the owner) | 16 / 0 / 1 | #110, #122, #125, #130, #133, #135, phase 05 PR | — | R9.5: Google consent name / logo and own auth domain are the owner's Google Cloud and Supabase settings |
| 06 | Bookings | ✅ Done | 17 / 0 / 0 | #108, #113 – #116, #166, #168 – #170, #172, #174 | — | — |
| 07 | Queue and chairs | ✅ Done | 8 / 0 / 0 | #104, #117 – #119, #173, #175 – #177, #179, #181, #174 | — | — |
| 08 | Shop system and roles | In Progress | 13 / 3 / 0 | #126, #132, #183 – #185, #187, #194, #196, #208 | — | remaining service options/bundles/worker prices, custom shop roles and MFA activation |
| 09 | POS, invoices, accounts | ✅ Done (2026-12-02) | 24 / 0 / 0 | direct to `main` (16e06fb, CI green) | — | — |
| 10 | Staff and payroll | ✅ Done (2026-12-02) | 9 / 0 / 0 | direct to `main` | — | — |
| 11 | Stock and suppliers | ✅ Done (2026-12-02) | 10 / 0 / 0 | #138, #142, #146, phase 12 part 9 | — | — |
| 12 | Subscriptions and branches | ✅ Done (2026-12-02) | 14 / 0 / 0 | #147, #148, #158, #159, #160; direct to main; part 9 (R20.3) | — | — |
| 13 | Referrals and promo codes | ✅ Done | 10 / 0 / 0 | #128, #195, #207, #209 | — | — |
| 14 | Customer, reviews, FAQ | ✅ Done (2026-12-02) | 20 / 0 / 0 | #108, #110, #127, #134, #145 | — | migration `…223_faq_help_bot` applied |
| 15 | Admin, security, performance, release | In Progress (20 / 24; only the release items left) | see register R25 – R31 | #101, #102, #106, #131, #140, #143, #144 | — | admin areas R25.1 – R25.8, E2E tests, performance; staging is the last step. 2FA and maintenance mode are built but off until the owner turns them on |

On 2026-12-01 the 13 open PRs (#120, #124 – #135) were merged into `main` together. Their migrations were renumbered `…139` – `…148` in merge order. «المزيد» keeps the vertical list of #121; the desk search of #132 shows inside its search box.

### Live database

Checked 2026-12-02 at `2ca613d`: all 109 repository migrations (through `20261212000212_plan_grace_and_temporary_activation`) are applied, none is applied without a file in the repository, every function and table they create exists live, and RLS is on for every public table. Run `node scripts/db-migrate.cjs --check` after every merge that adds a migration.

## Log

2026-12-13: #404 reconciled with #402 and merged as `d03d387d3f887e79a4d9770fc2e78bc4ee273064`. Exact PR checks `49063138053` (CI) and `49063138061` (Landing WebKit) passed; main checks `49063447301` and `49063447269` passed. Railway Staging `8e8b13b1-991c-4ee3-bcfe-96bb06ad7d16` and Production `9e20f3ae-0dc9-4cd4-a7cd-8ba8d23339eb` succeeded on that SHA. Staging visual QA and production route smoke (10 routes, including `/app` and `/ehlaqly.apk`) passed. No migration or commercial changes. #356 remains a P0 blocker; #368 remains deferred with V2 OFF. Full status: `docs/MASTER_EXECUTION_TRACKER.md`.
2026-12-13: PR #405 merged actual app screen imagery into the landing hero; exact-head CI `49064050684`, WebKit `49064050665`, and main code CI/WebKit `49064395933` / `49064395834` passed. Production deployment `d83fa94c-d976-45d5-ad38-c890d53dfc78` and Staging `a9670602-f4c7-4424-8ede-acb9b212d387` succeeded on `60126cc7cd364e1d98adf3ba79e122d4fac9b981`; visual Staging review confirms devices still blend into the page with the prior backdrop removal, and install links remain visible. Ten Production routes returned HTTP 200. Main CI `49064436700` for docs-only PR #406 was in progress at last check. PR #406 added the master tracker; #400 and #396 closed as superseded by #406. Desktop clone fast-forwarded to `60126cc` and verified clean with both AI handoff files present. Full project readiness remains open; #356 P0 and #368 deferred. See `docs/MASTER_EXECUTION_TRACKER.md`.

2026-12-10: booking reminders, live chat and customer arrival (owner brief; branch `feat/booking-comms`, migration 20261212000400, register BC.1 – BC.10). Also fixes the «تذكرة الحجز» card repeating on `/r/[id]` (a `key` on the ticket and chat made React add a copy at every refresh). Checks: tsc, 644 Vitest tests, webpack build, staging run with throwaway data (deleted). Native iOS / Android push still needs keys.
2026-12-05: the remaining-code PR finishes R13.5 bundles and options (migration 314), R25.6 areas, banners and terms re-consent (315), R27.4 least-privilege matrix and OTP replay tests (316 closes 4 trigger functions and 18 admin functions to signed-out visitors), R29.1 lazy desk sections (/barber first-load JS 415.0 → 370.4 KB gzip, `scripts/measure-js.cjs`) and 52 foreign key indexes (317), R31.1 per-plan money and limit tests and the plans browser check. The browser checks also made the shop page and the desk survive unexpected replies from `shop_extras`, `shop_worker_prices` and `shop_custom_get`. Checks: tsc, 547 Vitest tests, 10 Playwright checks, webpack build. Register: 214 / 220 done.
2026-12-05: audit fixes. Migration 318 takes every table-level grant away from anon / authenticated (Supabase's default privileges had given them ALL on every table; RLS was the only wall), keeps the explicit column grants, grants back only the reads the app makes (review_suggestions, service_catalog; own-row profiles, notifications, user_settings; push_tokens for the phone app), closes new tables by default and every trigger function. Banner links can't be `//host` (DB check + client). `/api/push/flush` throttles the whole run. tsc now fails on unused code (`noUnusedLocals`, `noUnusedParameters`). Register count corrected to 214 / 220. Merged as #223, migration 318 applied, Railway deployed; live grants checked (8 table grants, column grants kept, no trigger function open).
2026-12-05: branch cleanup. All 117 remote branches except `main` deleted (110 merged; 7 unmerged or changed after merge, kept locally as `backup/<name>`). AGENTS.md §2: every change goes on a new branch from `origin/main`, never on `main`; the team's test data is never deleted.

2026-12-05: #218 published the daily 1–999 customer booking reference after migration 310. The customer calendar adds slot status, the next available appointment and a shared confirmation check in migration 311.

2026-12-05: R9.10 updated for optional services per person, with a 30-minute default, preserved appointment validation and deferred price wording. Migration 309 and production verification are tracked in the handoff.

2026-12-04: #209 deployed at `d979f90` after green main CI. Migration 263 applied, 146 total and none pending. The isolated browser retried a coupon batch with the same key. Read-only production checks confirmed RLS, grants and the campaign audit trigger. Admin and health returned 200.

2026-12-04: #208 deployed at `35f9474` after green main CI. Migration 262 applied, 145 total and none pending. The isolated browser assigned a custom booking role. Read-only production checks confirmed the role-management RPC grants, protected table and audit trigger. Admin and health returned 200.

2026-12-04: #207 deployed at `3482e80` after green main CI (523 tests). Migration 261 applied, 144 total and none pending. The isolated browser recorded a refund review. Live read-only checks confirmed its RPC grants, RLS and audit trigger. Admin and health returned 200.

2026-12-04: #206 deployed at `f529e41` after green main CI (522 tests). Migration 260 applied, 143 total and none pending. Isolated browser retried with the same desk request after a lost response and reload. Live read-only checks confirmed RLS and grants and the duration-aware legacy RPC. Production health and barber routes returned 200.

2026-12-04: #205 deployed at `1fcb527`. Cold Chrome with identical fixture data measured 17,850 fewer initial JavaScript transfer bytes on admin home. Booking, customer search and report tabs were retested after the split, and production admin and health returned 200.

2026-12-04: #204 deployed at `73c5020` after green main CI. All 142 migrations through 259 are applied, with none pending. Isolated database and browser checks covered booking pagination and masked customer search. Live read-only checks confirmed grants and the index, and the admin route and health returned 200.

2026-12-04: #203 deployed at `220e154` with green CI. Isolated sharing, single and batch print, and PDF preserve the discount but omit the coupon code. Live health and barber route passed. A separate shop-owner fixture verified persistence of the shop toggle, the subscription tab, remote session sign-out and the FAQ in Help.

2026-12-04: #202 deployed at `327794e`. CI passed 517 tests, TypeScript, build and dependency audit. Linked identities and email signup return uniform initiation replies. The mail attempt is reserved atomically and a consumed latest code never reopens a previous one. Live login, account, health and OTP capability responded successfully. The unverified-phone fallback is still open in R27.4.

2026-12-04: #201 deployed at `4741553` after green main CI. The isolated browser exported Arabic CSV, Excel XML and PDF at mobile and desktop widths and checked delayed report ranges. Railway reported success and live admin and health returned 200.

2026-12-04: #200 deployed at `0adbd50` after green main CI. All 141 migrations through 258 are applied, with none pending. An isolated browser covered the customer and staff support flow. Read-only production checks confirmed table RLS, authenticated RPC grants and denial for anonymous users. Live health returned 200.

2026-12-04: #199 deployed at `16473f0` after 507 tests and green CI. Chrome verified worker replacement, cache removal, the explicit update button, offline fallback and preservation of a device draft. The public site serves worker v4.

2026-12-04: #198 deployed at `28d1847` after green main CI. The reset initiation tests cover uniform replies and delivery after the response. Sign-up and identity linking remain open in R27.4. Supabase Free lacks scheduled project backups for this project.

2026-12-04: #197 scheduled shop featuring at `91fae24`. All 499 tests, type-check, build and dependency audit passed in CI. Migration 257 applied, 140 recorded, none pending. Railway Wait for CI was enabled and the deployment moved from WAITING to SUCCESS after main CI passed. Discovery and health returned 200.

2026-12-04: R12.1 shipped in #196 at `c4383fe`. The isolated mobile/desktop desk offered the sections for the fixture role and opened the calendar and cash subviews. Railway reported success.

2026-12-04: R21.5 shipped in #195 at `f3146e9`. The isolated owner browser downloaded the invitation image and printed the same poster to PDF. Railway reported success.

2026-12-04: R12.2 shipped in #194 at `a774935`. Browser fixtures on phone and desktop exercised opening search, clearing results, saving a shortcut and reopening it from the sidebar. Railway reported success.

2026-12-04: #174 shipped at `44afe3d`. All 497 tests, TypeScript, Next build, npm audit and migration order passed. Migration 256 applied, 139 recorded, none pending. Railway reported success, and the isolated browser opened an older booking in POS after paging. #189 passed GPS fixture checks and the production Google endpoint continues to report off.

| Date | What | PR |
|---|---|---|
| 2026-12-01 | Step 1: audit, register, plan, tracker. Docs only | #100 |
| 2026-12-01 | S-01, S-02, S-03: OTP tries taken atomically; per-phone and per-IP limits on code checks; daily try budget per phone | (security PR) |
| 2026-12-01 | S-04: upload type from the file's bytes | #102 |
| 2026-12-01 | C-12, C-13: TV screen and public review replies removed | #104 |
| 2026-12-01 | Freeze lifted for the master plan (C-00) | #105 |
| 2026-12-01 | S-03: 3 code tries a day per phone | #106 |
| 2026-12-01 | R3.3, C-14: settings out of the header; no tax line | #107 |
| 2026-12-01 | C-16, R10: 10-minute reply limit; usage alerts 80 / 90 / 100 %; C-10: 3 customer tabs | #108 |
| 2026-12-01 | R3.5: English for the last Arabic-only strings | #109 |
| 2026-12-01 | C-09: new customer accounts by phone only | #110 |
| 2026-12-01 | Phase 02: four plans with limits and the System tier | #111 |
| 2026-12-01 | Phase 02: navigation and start page per plan; «سجل الطلبات» | #112 |
| 2026-12-01 | Phase 06: block a customer (R10.12), propose a time (R10.9), late grace (R10.11), calendar (R10.14) | #113 – #116 |
| 2026-12-01 | Phase 07: skip / cancel with a reason, move chair (R11.4), max wait (R11.8) | #117 – #119 |
| 2026-12-01 | Phase 04: «المزيد» list, sound tone, help menu, one plan picker (R8.1, R8.7 – R8.9) | #121 |
| 2026-12-01 | Phase 05: no account probing at sign-up; terms consent (R9.2, R9.8) | #122 |
| 2026-12-01 | Phase 04: shop logo (R8.5) | #123 |
| 2026-12-01 | The 13 open PRs merged together; migrations renumbered 139 – 148 | #120, #124 – #135 |
| 2026-12-02 | Review fixes (trial kept on early payment, staff pay hidden from managers), one receipt per order (R19.5), plan end reminders (R19.6), booking window per shop (R10.4), admin plan limits (R5.10), smaller header logo (R3.2); register as a checklist | direct to `main` |
| 2026-12-02 | Phase 09: split payment (R14.7), credit and debts with collection (R14.8) | direct to `main` |
| 2026-12-02 | Phase 09: returns as credit notes with restock and refund (R15.7); edit an invoice keeping the original (R15.6); managers may void older invoices | direct to `main` |
| 2026-12-02 | Phase 09 finished: line price / discount / worker, promo codes, staff cap, tips, own accounts, held carts, barcodes, one number sequence per business, paper sizes, address and closing message, PDF and batch print with a reprint log, expense photos and review, net profit summary, Excel, closed periods | direct to `main` |
| 2026-12-02 | Phase 10 part 1: worker record and status (R17.1), advance in instalments and tips per worker (R17.6) | direct to `main` |
| 2026-12-02 | Phase 10 part 2: pay types, cycles and versions from a month (R17.3); commissions by kind, before / after discount, tiers, split lines, paid invoices only (R17.4) | direct to `main` |
| 2026-12-02 | Phase 10 part 3: schedules, lateness, overtime, absent days, leave with approval, logged attendance fixes (R17.5) | direct to `main` |
| 2026-12-02 | Docs clean-up: old audit, deployment and test reports, the 2.0 audit and the customer V2 notes removed; the safe-execution plan merged into SECURITY_AUDIT.md; Google Places setup moved to railway.md | docs PR |
| 2026-12-02 | Docs: roadmap.md removed, feature freeze removed from AGENTS.md, HANDOFF.md added; AGENTS.md: one phase PR at a time, all plan files updated per part | docs PR |
| 2026-12-02 | Phase 03 finished: debts on the home numbers (R7.3), «حجز جديد» from the desk and walk-ins off the plan count (R7.4, R10.16), each person orders their cards (R7.5) | #152 |
| 2026-12-02 | Phase 02: one entitlements system per plan (R5.8), Basic limits (R5.5), plan colours (R5.11), floating bar, desktop sidebar, scroll and drafts (R6.2 – R6.4). R5.7 and R6.5 wait for branches | #151 |
| 2026-12-02 | Phase 01 finished: design tokens and shared states (R3.4, R3.9), English on every client screen (R3.5), responsive check (R3.8), accessibility (R3.10) | #150 |
| 2026-12-02 | Phase 10 part 4 (register marked complete): pay slips approve / pay / print and final settlement (R17.7); the worker's own «فلوسي» with leave and advance requests (R17.8) | direct to `main` |
| 2026-12-02 | FAQ help bot with no AI (R24.1 – R24.3): `faq` table + admin tab «المساعدة»; support WhatsApp / e-mail editable by the admin | FAQ PR |
| 2026-12-02 | Phase 12 part 6 (R19.11): plan payment history, numbered printable plan invoices (PDF from the browser), the invoice and refunds e-mailed to the owner, manual refunds logged by a payments admin (capped, locked, audited). Migration `…235_plan_payment_history_refunds` | phase 12 part 6 |
| 2026-12-02 | Phase 12 part 7 (R20.1, and R5.7 from phase 02): branches on Business. `branch_create`, branches run on the main subscription, extra branch fees prorated to the main period end and paid by one transfer invoice (`branch_fees_order`), locked when unpaid or off Business; desk shop / branch switcher. Migration `…236_branches_billing` | phase 12 part 7 |
| 2026-12-02 | Phase 12 part 8 (R20.2): central branch view for the owner (`branches_overview`) and branch managers (`branch_manager_set`); a manager stays inside their branch. Migration `…237_branch_management` | phase 12 part 8 |
| 2026-12-02 | Phase 12 part 9 (R20.3): move workers and stock between branches with a locked log, pause / archive / bring back a branch. Closes the items that waited on branches: R6.5 (phase 02), R18.3, R18.5, R18.9 (phase 11); phases 02, 11 and 12 done. Migration `…238_branch_moves` | phase 12 part 9 |
| 2026-12-02 | Phase 04 (R8.2, R8.6, R8.9, R8.12; C-11): owner card and photo cover / order in «بيانات المحل»; pinned bottom bar synced per person; how-to videos in «محتاج مساعدة؟»; barber / owner self-delete with review, typed confirmation and 30 days to withdraw, then the cron deletes. Migration `…239_phase_04_more_settings` | phase 04 |
| 2026-12-02 | Phase 05 (R9.6, R9.10, R9.15): quick sign-up with a device draft then the plan; bookings need a priced service; ready product and drink lists. Migration `…240_phase_05_onboarding`. R9.5 waits for the owner | phase 05 |

## Reconciliation checkpoint (2026-12-02)
- Baseline `9ae21de`: 135/220 Done (61.4%), 85 remaining; 43 in phases 01–08, 8 in 11, 10 in 12, 3 in 13, 3 in 14, 18 in 15.
- Phase 09: `16e06fb`; Phase 10: `c50099c`, `252ef75`, `c5c54dc`, `9ae21de`. No open PRs at baseline. Railway commit status reported success; latest GitHub CI and actual migration application were not independently verified.
- Next: phase 11, see `REMAINING_EXECUTION_PLAN.md`. Phase 09/10 register flags are not changed; complete regression and database checks before release.
- The database note above is historical, not proof that migrations remain unapplied today. Obtain a read-only migration-ledger comparison through an authorized operator; do not apply production migrations on this review branch.

## Phase 11 execution

Baseline CI passed for `9ae21de`. Railway production deployment 8211254429 succeeded. Both /api/health and /barber returned 200. Supabase reported every repository migration through 159 applied. PR #132 is closed, with its head included in main history. The Phase 09/10 register flags still require end-to-end release verification.

R18.3 and R18.4 remain open. Catalog saves and stock movements now support packing units, retry-safe stock entries, and explicit damage and loss reasons. No existing receipt or stock balance is rewritten. See the release and test reports for verification.

Phase 11 part 2 (`inventory_costing_and_counts`): R18.8 stock count with owner approval done. Weighted-average cost, shipping spread on supplier invoices and the stock valuation report added (R18.6 and R18.10 stay partial). Register: 136/220 Done.

R18.3 catalog variants give each size or colour a separate SKU in the existing product table. Prior receipts retain their recorded names. Branch pricing depends on phase 12.

Phase 11 part 3 (`purchase_orders_returns_statement`): R18.6 and R18.7 done (purchase orders with partial receipt, purchase returns, invoice photos, supplier statement). Register: 138/220 Done. Open in phase 11: R18.3 branch prices, R18.4 expiry, R18.5 warehouses, R18.9 branch transfers (need phase 12 branches), R18.10 labels.

Phase 11 part 4 (`stock_expiry`): R18.4 expiry and R18.10 labels done. Register: 140/220 Done. Phase 11 left: R18.3 prices per branch, R18.5 warehouses, R18.9 branch transfers and central buying; all three need phase 12 branches (R20.1–R20.3).

Phase 12 part 1 (`plan_grace_and_temporary_activation`): R19.3 temporary activation and R19.7 7-day grace done (conflicts C-07, C-08 resolved by the plan). Register: 142/220 Done. Phase 12 next: R19.1 bank transfer (touches `admin_confirm_payment`, wait for phase 15 PR #140), R19.8 launch offer dates, R19.9/R19.10 upgrade and downgrade, R19.11 payment history, R20.1–R20.3 branches.

Phase 12 part 2 (`launch_offer_dates`): R19.8 launch offer with admin dates done (C-06). Migration 220 also lengthens current trials of approved pre-launch shops to 1 Feb 2027.

Merge round (2026-12-02, owner asked to merge every open PR): #145 FAQ bot and #150 phase 01 merged (main merged into #150 and its new English and accessibility checks applied to the FAQ admin tab); #149 closed as a duplicate of #150; #141 closed as stale docs. Migration `…223_faq_help_bot` applied; `db-migrate --check` shows nothing pending; /api/health 200. Register: 153/220 Done.

## Customer experience V2

The review branch implements the customer UI refresh over the existing booking and ticket services. Google external discovery is gated by the server environment and the audited admin switch. See (removed 2026-12-02; see HANDOFF.md) and (removed 2026-12-02; see HANDOFF.md). The owner approved deployment after the release checks. Live Google activation and native device verification are tracked separately in the requirements document.

Phase 12 part 4 (`prorated_plan_changes`): upgrades charge the remaining difference and take effect on confirmation. A prepaid downgrade applies when the current period ends. Read-only history for disabled features remains open (R19.9).

Phase 12 part 5: the subscription screen gives shop owners read-only access to existing sales, customer, finance, inventory, purchasing and staff records after a downgrade (R19.9).

## Owner update — 2026-12-02

Owner update baseline 2d5b7cc: 178 of 220 original requirements marked Done, leaving 42. NEW-01–09 are tracked separately. This phase 14 change adds external shop photo/hours/directions support and expanded ticket data.

Phase 05 owner update: shared sign-in return-path checks and a basic shop registration draft. The plan selection from #164 is preserved. R9.5 remains open.

Phase 06, R10.13 partial. The desk now provides an explicit invoice-now or invoice-later choice to roles with POS access. Basic shows service completion. Existing dashboard recovery covers today’s unbilled bookings.

R10.14 production verified 2026-12-03. PR #168 merged at `5a0523c`; migration 242 applied, none pending. Railway 8255973297: health, barber, bookings and explore HTTP 200. The filter and paging flow passed in an isolated browser, and the live catalog confirmed the RPC and authenticated-only grant. No customer data was written to exercise the archive.

NEW-09 deferred by owner. #167 is closed with its branch retained.

R10.3: #169 deployed at `e8db0dc` (Railway 8256168610). Migration 243 applied, none pending. All 475 local tests and isolated browser booking flows passed. Public health, barber, bookings and explore endpoints returned 200. Existing booking calls remain supported.

R10.6 shipped in #170 at `2df3587`. Migration 244 applied; no pending migrations. Railway deploy 8256364996 and four public route checks passed. The plan choices were exercised in a local browser.

R10.10 shipped in #172 with migration 245 and the recorded production checks. Earlier local tests covered staff/customer cancellation and booking contact.

R11.8 part 1 (2026-12-03): auto close and open with the working hours (owner setting, manual control kept) and the open-items warning before closing; migration 246. 481 tests, TypeScript, build and migration order passed locally. Not checked in a browser. Pending PR CI, migration 246 and live checks. Part 2 (wait limit closes the queue) is next.

R11.8 part 1 merged in #173 at `a2e1be0`. Part 2 (2026-12-03): `shop_queue_state` (migration 247); the shop page closes «دلوقتي» while the wait is over the limit and the desk shows it. 482 tests, TypeScript, build and migration order passed. Not checked in a browser. Pending PR CI, migration 247 (and 246 if not yet applied) and live checks; then R11.8 is done.

R11.2 part 1 (2026-12-03): chair names, order, break / out of service (migration 248). 483 tests, TypeScript, build and migration order passed locally. Not checked in a browser. Branch `feat/phase07-chair-states` pushed; its PR opens after #175 merges.

R11.8 production verified 2026-12-03: #173 and #175 merged, migrations 246 and 247 applied, none pending; cron `ehlaqly-hours` present; Railway 8257219511 succeeded; home, barber and explore return 200.

R11.2: part 1 production verified (#176 at `1c2a9a6`, migration 248 applied, Railway 8257366084, public routes 200). Part 2 (fixed or changing worker; the worker keeps their record and picks a seat per day, migration 249): 485 tests, TypeScript, build and migration order passed. Not checked in a browser.

R11.2 production verified 2026-12-03: #176 and #177 merged, migrations 248 and 249 applied, none pending; Railway 8257521757; home, barber, explore and health return 200.

R11.4 (2026-12-03): drag and drop and «قدّم» in the desk queue (`shop_queue_reorder`, migration 250). 486 tests, TypeScript, build and migration order passed. Not checked in a browser.

R11.4 production verified 2026-12-03: #179 merged, migration 250 applied, none pending; the live desk bundle calls `shop_queue_reorder`; public routes 200. (GitHub still listed Railway deployment 8257726447 as in progress at 14:02 UTC.)

R11.5 (2026-12-03): service timer on the desk (migration 251). Editing services before the invoice and several workers per line already existed. Pay now or later waits for R10.13 (#174). 487 tests (the two source-scanning tests time out at 5 s on this slow disk and pass with a longer timeout), TypeScript, build and migration order passed. Not checked in a browser.

R11.5 timer production verified 2026-12-03: #181 merged, migration 251 applied, none pending; the live desk bundle has the timer; public routes 200.

R13.2 (2026-12-03): the customer file shows the debt (open credit invoices and the total owed), migration 252. Phase 08 started.

R13.2 production verified 2026-12-03: #183 merged, migration 252 applied, none pending; `shop_customer_get` live has `debt` (authenticated only); the live bundle has the debt card; public routes 200.

R13.6 (2026-12-03): optional manual cost per service (`shop_service_costs`, owner only, private), counted in the profit summary; migration 253.

R13.6 production verified 2026-12-03: #184 merged, migration 253 applied, none pending; `shop_service_costs` has RLS and no browser access; `acc_report` live has `services_cost`; the live bundle calls `shop_service_costs_get`; public routes 200.

R13.4 (2026-12-03): customisable loyalty card (visit number 3 – 30; gift free / percent / amount on the first service), migration 254. The three places that give the gift (`shop_finish`, `shop_close_ticket`, `pos_sell`) use `loyalty_gift`.

R13.4 production verified 2026-12-03: #185 merged, migration 254 applied, none pending; `shop_finish`, `shop_close_ticket` and `pos_sell` live use `loyalty_gift`; no shop's rule changed (all on the default); the live bundle calls `shop_loyalty_config`; public routes 200.

R13.5 part 1 (2026-12-03): service categories (`shop_service_categories`, owner only), shown grouped on the desk and the shop page; migration 255. Options, bundles and price per worker left.

R25.3 done (2026-12-05): part 1 #214 merged at `a95c8f0`, migration 267 applied, Railway deploy succeeded, public routes 200. Part 2: per-shop plan change and per-shop staff / chair / monthly limits with a reason and a locked log (migration 308, «الباقة والحدود» in the admin shop card). 529 tests, migration order passed locally. Owner decision: no paid Supabase for now, so backups and the restore drill (R30.1) are deferred.

R26.1 done (2026-12-05): custom shop role (`shop_custom_roles`, `chairs.custom_role_id`, `shop_custom_role_save` / `_delete`, `shop_team_set` takes `p_custom_role`), migration 312; UI «أدوار مخصصة» in the team panel. Also fixed the «slot_full» test that booked now + 3 hours (failed at night after closing).

R13.5 part 2 (2026-12-05): price per worker (`shop_worker_prices`, `svc_price_for`, owner sets it in the barber's profile), used by `book`, `shop_add_walk_in`, `shop_desk_book`, `shop_choose_arrival_services` and `pos_sell`; the shop page and the POS show it. Migration 313. Options and bundles left.

## Release 2.0 log

| Date | Phase | Decisions | State | Evidence |
| --- | --- | --- | --- | --- |
| 2026-12-12 | 15 Admin Dashboard 3.0 | A3.1 – A3.11 | Registered only | [ADMIN_3_MASTER_PLAN.md](../ADMIN_3_MASTER_PLAN.md); branch `docs/admin-3-register` from `c529bb6`; no code, no migration. Starts after the refactor plan and A3.1. |
| 2026-12-07 | 15 Ehlaqly 2.0 | 11, 12, 31 | Implemented, tested, live | Simple / full desk view; migration 319; #227. |
| 2026-12-07 | 15 Ehlaqly 2.0 | 37, 41 | Implemented, tested, live | Credit paid in parts (migration 320) and the «اخفي المبالغ» toggle; #228. |
| 2026-12-07 | 15 Ehlaqly 2.0 | 18, 34, 71 | Implemented, tested, live | Quick sale by amount; pause app bookings (migration 321); «هتأخر» (migration 322); #229. |
| 2026-12-07 | 15 Ehlaqly 2.0 | 88, 89 | Implemented, tested, live | Opt-in haircut reminder and view-only booking share link (migration 323); #230. |
| 2026-12-07 | 15 Ehlaqly 2.0 | 65 | Implemented, tested, live | Booking in 3 steps (services, time, confirm) with the step kept in the draft; 565 Vitest, booking e2e, build. |
| 2026-12-07 | 15 Ehlaqly 2.0 | Manual payments | Implemented, tested | Payment review: receiving details kept per order, «اطلب صورة أوضح», internal note, end temporary days, counters, temporary time left for the owner, copy amount (migration 326). [MANUAL_PAYMENT_SYSTEM.md](../MANUAL_PAYMENT_SYSTEM.md). |
| 2026-12-07 | 15 Ehlaqly 2.0 | Manual payments | Live | Several receiving accounts per method; the barber picks the number (migration 327, #236). 01044322905 and 01015820260 set live on both methods; `pay_targets()` returns both. |
| 2026-12-07 | 15 Ehlaqly 2.0 | Manual payments | Implemented, tested | Team-edited settings (migration 328): temporary days (1–14), payment instructions, confirmed / refused texts, transfer-picture retention with a safe nightly erase that keeps the fingerprint. |
| 2026-12-07 | 15 Ehlaqly 2.0 | Customer home design | Implemented, tested | Decisions 80 and 82: area + bell on top, «هتحلق فين النهارده؟» with the search, green «أقرب حلاق ليك» card and «احجز تاني», one-row filters (rating / available now / price), shop card with «احجز دورك». |
| 2026-12-07 | 15 Ehlaqly 2.0 | Shop page design | Implemented, tested | Decisions 83 and 84: big photo with share and favourite, rating, distance and «مفتوح لحد …», location / hours / photos buttons, services and prices grid, sticky «احجز دورك دلوقتي», optional booking details folded. |
| 2026-12-08 | 15 Ehlaqly 2.0 | Barber home: greeting + quick actions | Implemented | «صباح الخير / مساء الخير يا (الاسم)» (by the hour in Cairo) above the shop name and the open/closed switch; «إجراءات سريعة»: three big tiles «إضافة زبون» (desk booking on «دلوقتي») / «حجز جديد» (on «ميعاد») / «فاتورة جديدة», then الطلبات / الدور / مصروف. The day's numbers stay in «ملخص النهارده» (#247). No SQL. e2e updated + new test. |
| 2026-12-08 | 15 Ehlaqly 2.0 | Quick sale screen | Implemented | The POS opens on the quick sale: a big amount, كاش / تحويل / آجل (credit asks for the customer's phone), «تسجيل عملية البيع», and «إضافة تفاصيل الفاتورة عند الحاجة» to the detailed sale. Same `pos_sell` path, no SQL. e2e `quick-sale.spec.ts`. |
| 2026-12-08 | 15 Ehlaqly 2.0 | Day summary screen | Implemented | «ملخص اليوم» (owner) at the top of «الحسابات» ← «اليوم»: the day's net on a dark card; sales, expenses, goods cost, staff dues, customers (invoices), cash and transfers; «تقفيل اليوم» goes to the shift close. `acc_report` + `acc_day_report`, no SQL. e2e `day-summary.spec.ts`. |
| 2026-12-08 | 15 Ehlaqly 2.0 | New booking request card | Implemented | Name and booking number, time, services, «عدد الأشخاص», and اقبل / ارفض / «اقترح موعد آخر» (one tap to the free slots, `shop_propose_time`). No SQL. e2e `booking-request.spec.ts`. |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 2: no duplicate shop | Implemented | `register_owner` returns the shop already made by the same owner with the same name within 10 minutes (per-account advisory lock). Migration `register_owner_once`; DB test. Decision 2 → done (58 / 30). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 4: one desk per plan | Implemented | Matrix tests per plan and row (bookings, queue, sales, accounts, stock, custom, branches) plus pinned / favorite sections the plan lacks; the `plans` table checked against the matrix in tests and on the live DB. Decision 4 → done (59 / 29). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 7: one-tap walk-in | Implemented | «إضافة زبون» → «ضيفه للدور» with no data adds «زبون» on the haircut; details optional; retry-safe. e2e in workflows.spec.ts. Decision 7 → done (60 / 28). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 8: chairs | Implemented | Row locks in `pull_next` (chair `for update`, ticket `skip locked`); DB test for auto-assign, steering to a chair and no double seat. Migration `pull_next_locks`. Decision 8 → done (61 / 27). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 9: after the service | Implemented | Tests: the two finish buttons (e2e) and no receipt on «خلص والفاتورة بعدين» (DB). No code change. Decision 9 → done (62 / 26). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decisions 13 and 23: least data | Implemented | DB test: worker by name, service by name and price, product by name and price; role, commission, cost, category and stock later. Decisions 13, 23 → done (64 / 24). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 14: day summary and close | Implemented | DB test: the drawer difference and its reason are kept on the closed shift. No code change. Decision 14 → done (65 / 23). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decisions 16 and 22 | Implemented | A first-open hint per desk section, remembered after «فهمت» (e2e). Decision 22 is decision 14. Decisions 16, 22 → done (67 / 21). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 24: offline | Implemented | Offline quick sales queue per account and shop, sent with the same key when back online. Decision 24 → done (68 / 20). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 33: calendar | Implemented | Day and week calendar show free half hours next to bookings (`shop_slots`). e2e. Decision 33 → done (69 / 19). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 39: undo | Implemented | 10-second «تراجع» after a sale, a walk-in or deleting an expense, then it goes; a sale undo is a logged void. e2e. Decision 39 → done (70 / 18). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 43: smart guide | Implemented | e2e for the state-based setup guide and its saved dismissal. No code change. Decision 43 → done (71 / 17). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 47: sheets and pages | Implemented | DeskBooking moves to a bottom sheet; short vs long flows listed. e2e. Decision 47 → done (72 / 16). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 52: empty states | Implemented | First-action buttons on the creatable empty states (upcoming bookings, products, drinks). e2e. Decision 52 → done (73 / 15). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 53: confirms | Implemented | Confirmation on the 7 sensitive desk actions that had none. e2e. Decision 53 → done (74 / 14). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 55: plain errors | Implemented | English technical errors map to plain Arabic with a next step. Unit tests. Decision 55 → done (75 / 13). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decisions 59 and 60: plan choice | Implemented | Pick-by-need question in «الاشتراك» as at sign-up; comparison optional. e2e. Decisions 59, 60 → done (77 / 11). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 69: live queue | Implemented | Queue count and near-turn alert only for queue shops on the request page. e2e. Decision 69 → done (78 / 10). |
| 2026-12-09 | 15 Ehlaqly 2.0 | Decision 79: sign in while booking | Implemented | Sign-in bottom sheet on the booking confirm step; booking kept. e2e. Decision 79 → done (79 / 9). |
| 2026-12-08 | 15 Ehlaqly 2.0 | «اختيار الخدمات» checklist | Implemented | On «الخدمات», the owner sees the ready list with a tick for each service the shop offers and a price box next to each ticked one; «احفظ (N)» sends only the changed services through `shop_service_configure` (minutes, photo and description kept; the database checks the price). The detailed rows stay below. No SQL. New e2e/services.spec.ts. |
| 2026-12-08 | 15 Ehlaqly 2.0 | Shop sign-up in 3 steps + plan by question | Implemented | «افتح محلك» is now 3 steps with a progress line: 1 بيانات المحل (shop, name, phone), 2 مكان المحل (address, «استخدم مكاني», map; the shop opens here through `register_owner`), 3 اختيار الباقة: four questions (حجوزات بس → الأساسي، أدير محلي بالكامل → الاحترافي، أكتر من فرع → بيزنس، حسابات بس → سيستم) show the plan that fits with its price and limits from `plans_public`; System is not on the free trial, so it says to subscribe from «الاشتراك». «شوف كل الباقات» and «بعدين» stay. No SQL. New e2e/register.spec.ts. |
| 2026-12-10 | 15 Ehlaqly 2.0 | Location System 2.0 (R9.7b) | Merged #318, migration live | Migration 358 applied 2026-12-10; OSM import done (83 places); audit apply waits for the owner in admin. Dry run on production: 17 shops, 0 branches, 13 fine, 4 to hide and ask (3 address in another governorate, 1 downtown default). OSM dry run: 83 places (39 new, 44 updated), 16/27 governorates. 652 Vitest, build. MapLibre + OpenFreeMap, Leaflet removed. |
| 2026-12-12 | 15 Ehlaqly 2.0 | Smart startup V2 location permission (R9.7b follow-up) | Local verification complete | First-use customer and on-demand shop permission guidance, manual alternative, stronger accuracy check for shop pins. Full browser suite passed in an isolated Chrome test environment. See [App startup](../APP_STARTUP.md) for scope and remaining device checks. |
| 2026-12-08 | 15 Ehlaqly 2.0 | Default look + barber sign-in | Implemented | Owner's decision: the app opens light and «احترافي» (`DEFAULT_PREFS`, `PREFS_BOOT`, `<html>` in layout, manifest colour), even on a phone in dark mode; dark and the other styles stay a choice; a saved choice is kept. So the barber sign-in is not dark (the 2.0 picture is overridden); it gains «تصفح الباقات والأسعار» (/barbers, prices from `plans`). Sign-in logic unchanged (+20, Google, e-mail when on). 576 Vitest (new prefs-default.test.ts), webpack build; checked on mobile. No SQL. |
| 2026-12-08 | 15 Ehlaqly 2.0 | «حسابي» design | Implemented | «أهلاً يا (الاسم)» with an edit icon (the name is saved through `ensure_profile`, the phone stays), one menu: بياناتي الشخصية / الحلاقين المفضلين / الولاء / الأجهزة المسجلة / الإشعارات / اللغة والمظهر / ساعدنا نطور احلقلي (a suggestion goes to the team as a support ticket), then «تابعنا» with «محتاج مساعدة؟», and a red «تسجيل الخروج». No SQL. 573 Vitest, build, new e2e test. |
| 2026-12-08 | 15 Ehlaqly 2.0 | «حجوزاتي» design | Implemented | Three tabs (القادمة / السابقة / الملغاة; a booking in the chair shows with the upcoming ones). The upcoming card: shop and status («مؤكد» only after the shop accepted), big booking number, people ahead and expected wait (the same `shop_state` estimate as the booking page, system shops only), «تفاصيل الحجز», and «اللوكيشن» / «هتأخر شوية» / «إلغاء الحجز» (with a confirm). No SQL. `LateNotice` moved to its own component. 573 Vitest, build, new e2e test. |
| 2026-12-08 | 15 Ehlaqly 2.0 | Quick booking design | Implemented | Time step: «أقرب دور» / «ميعاد محدد» and the estimated wait card («أقرب دور متوقع: N دقيقة», from `shop_queue_state.wait_min`, marked as an estimate); the final button says «تأكيد الحجز». |
| 2026-12-07 | 15 Ehlaqly 2.0 | 73 | Implemented, tested, live | A signed-out device is refused at once: `require_user`, `require_staff` and `require_owner` check the token's `session_id` in `auth.sessions` (migration 325, hint `session_ended`); the app then signs out locally. |
| 2026-12-07 | Integrations | 76, NEW-09 | Code done, off until keys | Paymob plan payments with signed webhook (migration 324) and Apple Pay through it; «كمّل بحساب Apple» shown when Apple is on in Supabase; 563 Vitest, build. |
| 2026-12-07 | 01 Design and identity | 46 (R3.4) | Implemented, local tests passed | Montserrat Arabic Bold (700) for Arabic and English; 547 Vitest and 11 isolated Chromium checks; production smoke checks cover the baseline build. |
| 2026-12-07 | Audit | 1–75 | Baseline mapped | [Implementation status](IMPLEMENTATION_STATUS.md), main and live Railway commit `8752303`. |

## 2026-12-13 current landing/release checkpoint

| Item | Status | Evidence |
| --- | --- | --- |
| Signature Premium landing (#401) | Merged and deployed | Current main includes #401 and #403; CI `49060309438`, Landing WebKit `49060309429` passed. |
| Remove backdrop behind hero devices (#403) | Merged and production-verified | Main `567eaa93`; PR CI `49061240387` and main CI `49061635416` passed. Staging `6ca5f53a` and Production `c9f1bcc6` SUCCESS. Visual review confirmed the backdrop removal and plan loading after scroll; 8 Production routes return 200. |
| Staging account deletion/Railway credentials | Synthetic lifecycle verified | Fixed invalid Staging key configuration; immediate/scheduled deletion, tombstone/Auth retirement, stale-token rejection, and test-user cleanup passed. Genuine social OAuth re-registration remains open (#356 P0). |
## December 12 development plan

| Date | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 2026-12-13 | Smart Home A | Implemented, tested, merged and deployed | #364; exact-head CI passed; merge commit is an ancestor of current staging and production SHAs. | 
| 2026-12-13 | Smart Home B | Implemented, tested, merged and deployed | #384 → `08feb838`; CI #49034415509 and main CI #49034867631 green (821 unit tests, 56 E2E); Railway staging `fe37caff` and production `171921a3` SUCCESS. No SQL. |
| 2026-12-13 | Smart Home C | Implemented, tested, merged, migrated and deployed; Railway services healthy | #388 + security follow-up #389; main CI #49043877988: 87 Vitest files / 825 tests, 57 E2E, tsc/lint/audit/build; migrations `20261212224957` + `20261213000100` applied both DBs; Railway Staging `e3132460`, Production `677086be` SUCCESS on `923c015`. Supabase mutable-search-path advisor back to baseline 43. Manual browser walkthrough not separately performed. |
| 2026-12-13 | Smart Home D | Implemented, tested, merged and migrated | PR #391; migration `20261213005200_barber_home_timeline.sql` appears in both custom ledgers; both live application trees include D. Current Railway health is Online/no issues. |
| 2026-12-12 | MD-01, MD-02 | Local audit and account implementation; integrated CI pending | Isolated branch, shared account components and browser coverage. See HANDOFF for validation and release status. |


- 2026-12-12 — Owner requested independent branded A4 door QR poster. Branch fix/door-qr-a4-poster: separates QR from thermal receipt print, official logo, actual shop link/referral parameter, vector QR with four-module quiet zone, clear steps, Arabic/English, isolated single-sheet print, Playwright PDF regression. No subscription screen/pricing changes (issue #368 deferred). CI and release verification pending.

- 2026-12-13 — Smart Home D follow-up: complete future appointment list from existing accepted booking rows, deduplicate, reject non-booked/invalid-date rows, use existing permission gates and no new request. Unit/E2E added; #391 merged, migration applied in both DBs and app tree released. #394 commercial reference merged; exact-main CI green.

- 2026-12-13: owner approved Landing Page 2.0 Signature Premium. Initial code pass on feat/landing-signature-premium; see [phase plan](LANDING_PAGE_V2_PLAN.md). No phase marked fully released.

| 2026-12-13 | Phase 04/14 R8.9/R24.1–R24.3 | Owner cancelled support chatbot; shared customer/barber help and admin UI updated, direct support and booking chat retained. Historical FAQ records remain. | PR #417 merged/deployed as `2bd6271`; exact-head and main CI/WebKit passed. Cairo-midnight fixture fixed using Cairo noon. No migration. |
| 2026-12-14 | Smart Home F | Business branch selection, Startup barber role and signed-out desk load | PR #418 merged as `554bb89`; exact-head CI `49172458415` and main CI `49172921578` pass. Focused Playwright 8/8. `scripts/measure-js.cjs --json`: `/barber` 17 scripts / 1,124,201 raw / 334,652 gzip → 15 / 943,085 / 282,665 (about 16% gzip reduction). Staging `a3c68b1f` and Production `37174b93` SUCCESS/Online on the merge SHA; one replica each, no warnings. Staging `/`, `/api/health`, `/app` and Production `/`, `/api/health`, `/app`, `/ehlaqly.apk` returned 200. One client health connection timeout did not reach Railway; retry and service HTTP logs returned 200. No migration. F still needs authenticated Staging and device acceptance. |
| 2026-12-14 | 15 Admin Dashboard 3.0 | A3.1 | Verified on staging and production | Read-only catalog check of both databases from `main` `3a02127`; 223/223 migrations applied in both; main CI `49181828753`; nightly backup `49197388042`. Table in [ADMIN_3_MASTER_PLAN.md](../ADMIN_3_MASTER_PLAN.md). Docs only. Next: A3.3 waits on owner question 3 (Shop ID visibility/branches). |
| 2026-12-14 | 15 Admin Dashboard 3.0 | A3.3 | Implemented and tested | `shops.shop_code` from 1000 (migration `20261214041803_shop_public_code.sql`), DB tests «public shop code from 1000». Migration goes staging first, then production, after merge. |
| 2026-12-14 | 15 Admin Dashboard 3.0 | A3.3 | Merged, migrated (staging, then production) | #426 `73e41eb`, CI `49211758808`; staging 7 shops → 1000–1006; backup `49212325613`; production 60 shops → 1000–1059, no nulls/duplicates, creation order; 0 pending both. No app deploy needed. |
| 2026-12-14 | Fix (all phases, R3.5) | Arabic digits in numbers filled into translated text | `translate()` formats every number placeholder in the screen language, so «٥٦ محل» no longer sits next to «1 كرسي فاضي» / «من 30 جنيه». Step counter and debt range moved their literal numbers into placeholders. Unit test in `src/lib/i18n.test.ts`; E2E text checks accept both digit styles. No migration. |
| 2026-12-14 | Fix (phase 15, customer shop page) | Shop photo gallery on phones | Dots were 10×10 px tap targets; now 28 px (24 px after the look zoom, WCAG 2.5.8) with focus ring and reduced-motion; a horizontal swipe on the photo moves to the next one (reading direction); dots are a labelled group with `aria-current`. E2E `e2e/shop-gallery.spec.ts`. No migration. |
| 2026-12-14 | 15 Admin Dashboard 3.0 | A3.4 part 1 | Implemented and tested | Owner: code shown before booking. Shop page, search cards, admin Ctrl+K and shops list; search by Arabic/Latin digits without bypassing visibility. Migration `20261214043512_shop_code_show_and_search.sql`; DB tests 431/431 locally. |
| 2026-12-14 | 15 Admin Dashboard 3.0 | A3.4 part 1 | Merged, migrated, deployed | #430 → `6e67203` (exact-head CI `49214885964` + WebKit). Staging migrated + auto-deployed; live check: cards and shop page carry the code, Arabic-digit code found from 1 km away, a non-listed shop not found. Backup `49215410226`, then production migration (0 pending) and Railway production deploy of `6e67203` (ACTIVE, also ships #427/#428). Production: `/api/nearby?q=١٠٠٠` returns the shop with code 1000; its page shows «كود المحل ١٠٠٠»; Uptime run `49216913275` passed. |
| 2026-12-14 | 15 Admin Dashboard 3.0 | A3.4 part 2 | Implemented and tested | Shop code on customer bookings, ticket, share page, receipt header, admin booking/shop detail and support. Migration `20261214052730_shop_code_on_bookings_receipts_support.sql`; DB tests 432/432 locally. |

## Admin OS 4.0 — 2026-12-14

Owner approved EHLAQLY ADMIN OS 4.0 on 2026-12-14; see `docs/ADMIN_DASHBOARD.md`. First candidate A4-01/A4-02: preserve #books and books permission, label السيستم, Cairo date presets, guard expense input and concurrent clicks; isolated E2E added. No new financial ledger or schema, no live financial writes; CI and release pending. Server-side idempotency, manual revenue, treasuries, accounting reconciliation and advanced metrics remain subsequent phases.

A4-01/A4-02 merged: #434 → `89fd675` (no migration). A4-05 part 1 on `feat/admin-os-expense-void-reason`: expense void needs a reason and fails on missing/already voided rows, `p_request` makes a retried add return the first row, `platform_expenses_guard` blocks edits after insert (migration `20261214051901_admin_expense_void_reason.sql`).
| 2026-12-14 | Fix (phase 15, customer shop page) | No sideways scroll on 320 px phones | Live sweep of 13 public routes at 320/768 px: only `/s/[slug]` overflowed (22 px), from the three booking steps (`1fr` kept the words' min width). Now `minmax(0, 1fr)`, and under 360 px the step number sits above the word; step numbers follow the screen digits. E2E in `e2e/shop-gallery.spec.ts` fails before the fix (22 px) and passes after at 320/360/375. No migration. |
| 2026-12-14 | 15 Admin Dashboard 3.0 | A3.4 part 2 | Merged, migrated, deployed | #437 → `dee8b92` (exact-head CI `49220286809`); migration renamed to `20261214052730_shop_code_on_bookings_receipts_support.sql` to sort after other sessions' migrations. Staging migrated (8/8 functions return `shop_code`); backup `49220879848`; production migrated (0 pending, 8/8); Railway production deployed `c2c00af` (ACTIVE); Uptime `49221755959` passed. |

A4-01/A4-02 (#434 → `89fd675`) and A4-05 part 1 (#439 → `99798ab`, exact-head CI green) released 2026-12-14: migration `20261214051901_admin_expense_void_reason.sql` applied to staging (verified: new signatures only, authenticated-only grants, `platform_expenses_guard` blocks edits, rolled-back test left no rows), backup run `49219544789`, then production (same checks; the run also applied #438's `20261214052723_subscription_v2_system_only_staff_20.sql`, already on staging). Railway production deploy of `ad052a5` (main CI green) ACTIVE; `/api/health` ok.
| 2026-12-14 | Fix (R3.5, English visitors) | Shop page hydration and Arabic-only pages in English | Live sweep in English and dark mode. (1) `/s/[slug]` threw React #418 for English visitors: prices added in #427 read `<html lang>` while hydrating; they now follow `prefs.lang` (`fmtNum`). (2) `/barbers`, `/app`, `/privacy`, `/terms`, `/area/*` are Arabic only by design but flipped to LTR in English (punctuation at the wrong end); their roots now carry `dir="rtl" lang="ar"`. E2E `e2e/shop-ssr.spec.ts` and `e2e/arabic-only-pages.spec.ts` fail before, pass after. No migration. |
| 2026-12-14 | Fix (R3.5, English visitors) | Shop code broke hydration on the shop page | After #448 went live, `/s/[slug]` still threw React #418 in English. `next dev` showed the diff: «كود المحل ١٠٢٤» (server) vs «1024» (client), because `fmtCode` read `<html lang>` while hydrating. `fmtCode` takes the language; LiveShop passes `prefs.lang` (also for the paused-bookings time). SSR fixture now has a shop code and the English E2E checks it. No migration. |
| 2026-12-14 | 15 Admin Dashboard 3.0 | A3.2 | Sections covered | 13 admin tabs × 6 widths × RTL/LTR × light/dark in E2E with per-section fixtures; fixed missing `.wrap` CSS rule (filter rows never wrapped, 80 uses) and the mobile admin grid column (`minmax(0, 1fr)`). Not covered: open detail panels/dialogs. |
| 2026-12-14 | 15 Admin OS 4.0 | A4-04a | Design + read-only dry run | ledger design `docs/ADMIN_LEDGER_DESIGN.md` + read-only `scripts/ledger-dry-run.cjs`; production has 0 paid invoices and 0 expenses (nothing to backfill), staging 1 balanced entry matching `admin_books`. Finding: `invoices`/`plan_refunds` cascade-delete on `admin_purge_shop`; the ledger keeps text source ids, no FK. Owner decisions pending: treasuries + opening balances, Paymob clearing, cash basis, who closes a month. |
| 2026-12-14 | 15 Admin Dashboard 3.0 | A3.9 | Implemented; release pending | Branch `feat/admin-a3-9-date-ranges` from `ffad060`; Cairo calendar presets/custom ranges, equal-length previous comparison, daily/weekly/monthly zero-filled buckets. `npx tsc`, all 853 Vitest tests, build, migration-order and focused Admin home responsive E2E (1/1) passed locally. PR/CI, staging-first migration, production backup/migration/deploy and live verification remain. |
| 2026-12-14 | 15 Admin Dashboard 3.0 | A3.2 release | Merged, deployed | #453 → `4cb4ad5`. CI: `static`, `e2e`, `webkit` passed on the exact head; the aggregate `check` job never started because GitHub Actions billing was blocked (2026-12-14 ~15:37 UTC, fixed the same day), so the owner approved merging without it. Railway production deployed (ACTIVE); ehlaqly.com and `/api/health` answer; the live CSS contains `.wrap{flex-wrap:wrap}` and `.admin-main{grid-template-columns:minmax(0,1fr)}`. |
| 2026-12-14 | 15 Admin OS 4.0 | A4-04b | Ledger schema | Migration `20261214205326_platform_ledger.sql`: treasuries, write-once balanced journal in piasters, one entry per source/request, reversal with reason, internal `platform_ledger_post`, read `admin_ledger` (`books`). Only treasury `unassigned`; nothing posts yet (A4-04c). |
| 2026-12-14 | Fix (R3.5, barber desk) | Desk labels in English and the drinks header at 320 px | Fixture sweep of every desk tab at 320 px (ar/en, pro/system). Quick-sale tabs «خدمات / منتجات / مشروبات», the simple-mode stats headings «النهارده / الشهر ده» and the add button «مشروب جديد» stayed Arabic in English (labels in data arrays skipped `t()`). The drinks header pushed the screen 34 px sideways at 320 px; it now wraps. E2E `e2e/barber-english.spec.ts` fails before, passes after. No migration. |
| 2026-12-14 | 15 Admin Dashboard 3.0 | A3.8 part 1 | Shop 360° tabs | Migration `20261214211626_admin_shop_activity.sql`: one read-only RPC (needs `shops.read`; bookings/reviews/audit parts null without `bookings.read`/`moderation`/`audit.read`). Shop panel tabs: overview, bookings, reviews, notes, audit. Shared labels moved to `src/components/admin-labels.ts`. A3.2 test hole closed (it measured before data loaded): now waits for network idle, which exposed and fixed 320 px overflows in the shops card name row and the plans editor rows. |
| 2026-12-14 | 15 Admin OS 4.0 | A4-04c | Ledger posting | A4-04b live (#462 → `ccf8fa0`, staging run `49392185689`, backup `49392389692`, production verified). Migration `20261214212419_platform_ledger_posting.sql`: AFTER triggers post paid invoices (money only), refunds, expenses and expense voids (reversal with reason) in the same transaction; backfill by source id; all treasury lines `unassigned` until the owner names treasuries. |
| 2026-12-15 | 15 Admin OS 4.0 | A4-04c | Released | #467 → `2637cda`, applied to staging and production. Verified read-only on production (3 triggers, no browser execute, 0 unbalanced, ledger = source tables, 0 entries) and with a rolled-back expense + void on staging. Next: A4-05 part 2, waiting on the owner's treasuries and opening balances. |
| 2026-12-15 | 15 Admin OS 4.0 | A4-05 part 2 | Treasuries | `20261215050134_platform_treasuries_ui.sql`: owner-named treasuries, opening balance once, transfer with fee, other income, reversal with reason, expense treasury, routing by payment method, `admin_books` counts other income and fees. Owner approved Paymob clearing, cash basis, super-admin month close. Left: expense receipt image. |
| 2026-12-15 | 15 Admin OS 4.0 | A4-05 part 2 | Migrated | #487 → `a4f5b74`. `20261215050134_platform_treasuries_ui.sql` and `20261215054641_subscription_v2_addon_quote.sql` applied to staging (workflow `49583915659`) and, after backup `49584081843`, to production from main `4d4ce29`; no pending migrations left on either. UI deploy pending. |
| 2026-12-15 | 15 Admin Dashboard 3.0 | A3.10 part 1 | Integrated, verified locally | #471 merged with main (only HANDOFF conflicted). tsc OK, lint 0 errors, vitest 92 files / 870 tests, build, E2E `admin-stats-money` + `admin-responsive` (14) pass. Migration `20261214232416_admin_stats_revenue_split.sql` not applied yet: Staging → backup → Production → Railway deploy after merge. A3.9 marked done (#460, both DBs). |
| 2026-12-15 | 15 Admin Dashboard 3.0 | A3.10 part 1 merged, part 2 | #473 merged `2b58bae` (exact-head CI green; also fixed two login E2E tests left red on main by #474). Part 2: `admin_ops_summary()` (plan states, urgent tasks, push health), migration `20261214234210_admin_ops_summary.sql`; tsc, lint 0 errors, vitest 92 files / 873 tests, full Playwright 106 passed locally. Migrations not applied (no DB access from the cloud session). |
| 2026-12-15 | 15 Admin Dashboard 3.0 | A3.8 part 2 | Shops table, bulk actions, CSV | #477 (A3.10 part 2) merged `4d83d73` first. A3.8: cards/table toggle, tick shops, bulk activate/verify/hide/show/suspend/restore after one confirm sheet (existing per-shop RPCs, each still checks permission), CSV of the filtered list. No migration. tsc, lint 0 errors, vitest 873, full Playwright 107 passed (new `admin-shops-bulk`). |
| 2026-12-15 | 15 Admin Dashboard 3.0 | A3.5 | Admin adds a shop in the barber's name | #478 (A3.8 part 2) merged `28b4a2c`. A3.5: `shop_drafts` + `admin_shop_draft_create/_cancel`, `admin_shop_drafts`, `my_shop_drafts`, `claim_shop_draft` (verified phone only), admin form with governorate/city/map/Google Maps link, barber «محل مستنيك» card. tsc, lint 0 errors, vitest 877, full Playwright 111 passed. Migration not applied yet. |
| 2026-12-15 | 15 Admin Dashboard 3.0 | A3.10 release | Live | Owner-account checkpoint on #481: `20261214232416` and `20261214234210` applied and verified on Staging and Production, both on `33a0fff`, ledger 239/239. A3.10 checked. |

2026-12-15: #481 merged and deployed SUCCESS on `abc7f6a`, CI/WebKit subsequently green. V2 scheduled staff/boundary candidate in 20261215003700_subscription_v2_scheduled_staff.sql; no activation, CI pending.
| 2026-12-15 | 15 Admin Dashboard 3.0 | A3.8 follow-up | Confirm on every risky action | `askConfirm` now comes before: delete area, cancel scheduled notice, refuse payment, end temporary days, remove a team role, record a refund (each was one tap). No migration. |
| 2026-12-15 | 15 Admin Dashboard 3.0 | A3.8 release | Live | Production ACTIVE on `3ce5204` (includes #488); ledger 242/242 on Staging and Production; public pages 200. |


**2026-12-15 — Admin release reconciliation:** #487 (A4-05 part 2, treasuries/transfers/other income) merged as `a4f5b74` after exact-head CI `49470393984` and WebKit `49470393970` passed. #491 (guest phone signup) merged as `5859014` after exact-head CI passed. The new treasury migration `20261215050134_platform_treasuries_ui.sql` has not been verified applied in either environment; use the project's guarded migration/backup sequence from green current main, then deploy. #483's tested 11-card customization was reconciled on current main, preserving newer translations and finance changes; fresh CI required. No treasury balance, real payment, or live data changed by this session. A3.10 marketing snapshot remains on its separate branch; A4-06 onward not complete.


**2026-12-15 — A4-06 invoice follow-up, corrected integration:** #494 original head had 884/885 unit tests passing; one missing English translation (`المرجع`) failed coverage. Browser E2E and WebKit passed. Translation added and candidate reconciled from latest main `e3a7798` (including #492) without losing V2 release notes or financial changes. New branch `feat/admin-a4-06-invoice-followup-ready`; fresh exact-head CI required. No migration or payment change. #493 previously merged and Staging deployed. Treasury migration and protected production release remain outstanding. Full partial settlements, confirmed receivables, suppliers, reconciliation and month close remain open. Keep V2 OFF.


**2026-12-15 — A3.10 marketing integration checkpoint:** #495 invoice follow-up merged as `2138995` after exact-head CI and WebKit succeeded; Railway Staging ran this SHA successfully. #496 private V2 quota quote merged as `4d4ce29` after CI `49475946081` succeeded. Reconciled the existing marketing snapshot on latest main, preserving the quota SQL, prior invoice labels and V2 handoff. Overview displays permission-checked bounded coupon/referral metrics, explicit scope, no estimated acquisition cost, retry and reports. No migration, payment or price changes in this PR. Translation key inspection passed; new CI required. Treasury and V2 quote migration rollout remain separate, production not certified; V2 stays OFF. Next admin work: complete marketing acceptance, confirmed receivables/partial settlement and supplier ledger, then month close, staff/assets, cost monitoring and insights.
| 2026-12-15 | 15 Admin Dashboard 3.0 | A3.7 | Owner money rules in code | `20261215171232_admin_free_days_shop_discount.sql`: `admin_shop_free_days`, `admin_shop_set_deal`, `admin_refund_payment(p_stop)`; price in `plan_quote_for` / `plan_order_with_provider`. 8 new DB tests, 3 E2E. |


**2026-12-15 — A4-02/A4-03 simple finance workspace (candidate):** split the existing `#books` workspace into summary, expenses, treasuries, pending invoices and reports with a compact default summary and explicit navigation. Existing server RPCs, permissions, financial definitions and export scope are unchanged. Expense drafts survive section switching; treasury report is scoped to the exact selected dates. Updated mobile E2E fixtures to exercise the new navigation and preserve validation, idempotency and invoice filters. No migration. CI, merge and live acceptance pending; no actual financial data changed. Next: complete A3.6 outside-payment recording and remaining A4-06/F05 supplier/receivable workflows according to approved no-part-payments subscription policy.


**Owner decision 2026-12-15 — OTP cost reduction:** existing customer/barber sign-in uses country + mobile → password → authenticated server role; no signup OTP sent for ordinary login. New account still verifies by OTP; password recovery uses existing reset methods. Old unified verification cannot grant a session to an existing account. Preserve MFA and other security/ownership verification, signup, Google, booking return path and existing accounts. Candidate only; CI, integration and release pending.


**2026-12-15 — #522 admin mobile and KPI navigation (candidate):** mobile header no longer sticky below desktop width; compact cards/search/touch navigation, all 11 overview KPI destinations (permission checked), current pending amount and actionable review-only screen from the same existing RPC, existing confirm/reject/receipt flow preserved, paid history dates and booking source/status/range, shop snapshot filters and browser hash/back/refresh. E2E extends `admin-stats-money` with a synthetic 2900 EGP payment, real tap and review screen. No SQL, live writes or pricing changes. Not locally tested (GitHub DNS unavailable), CI/merge/deploy/device verification pending. Exact count reconciliation still open: capped shop/customer lists, test-shop exclusion in booking history, period-issued pending invoices versus global review queue, shop sales, region/chart/ops/marketing drill-downs and all top-header actions. Customer card currently opens existing customer search, not a paginated customer list. Keep #522 open until these and live mobile acceptance are verified.

Central admin control AC-01: implementation under review on feat/admin-central-appearance. Reuses admin_set_flag/app_flags and platform-sensitive permission; no schema change. Central theme/style override, offline cache, user-preference restoration and clear locked controls. Unit tests pass; full suite/browser and release pending. Inactivity/response defaults in docs/تحكم الادمن.md are approved, but AC-02–07 remain unimplemented/unverified; no live restrictions enabled.
