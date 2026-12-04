# HANDOFF

Where the work stands, for the next person or AI session. **Read it first; update it at the end of every session** (rules in [AGENTS.md §0](AGENTS.md)).

Last updated 2026-12-03. Phase 07 done except R11.5 «pay now or later» (waits for #174, R10.13). Phase 08: R13.2 customer debts done and live (#183, migration 252); R13.6 service cost done and live (#184, migration 253); R13.4 custom loyalty done and live (#185, migration 254); part 4 is R13.5 service categories (migration 255).

## The goal

Finish the owner's master plan (15 phases, 220 requirements in [`docs/MASTER_REQUIREMENTS.md`](docs/MASTER_REQUIREMENTS.md)) to production standard, so احلقلي can launch and be sold to barber shops:
- every requirement built in the database first (SQL functions + RLS), then the UI;
- tested (DB tests in `src/lib/db.billing.test.ts`), with CI green;
- merged one phase at a time, migrations applied to the live DB after each merge;
- staging, backups and the rollback plan come last, after everything else.

## Where things stand

- Register: **190 / 220 done**. The live DB has every migration on `main` applied (`node scripts/db-migrate.cjs --check`: none pending).
- Phase work runs **one PR at a time** from `main`. PRs #168 through #170 are deployed. The next PR covers R10.10.
- The phase 12 session was stopped by the owner on 2026-12-02 after part 5 (`02e447f`). A new session finished phase 12 (parts 6–9: R19.11, R20.1 – R20.3) and the items that waited on branches (R5.7, R6.5, R18.3, R18.5, R18.9).

| Phase | State | Left |
|---|---|---|
| 01 Design and identity | ✅ done (#150) | — |
| 02 Navigation and plans | ✅ done (#151, phase 12 parts 7 and 9) | — |
| 03 Home and dashboard | ✅ done (#152) | — |
| 04 More and settings | ✅ done (phase 04 PR) | — |
| 05 Auth and onboarding | 16 / 17 (phase 05 PR) | R9.5 only: the owner's Google Cloud / Supabase settings |
| 06 Bookings | 15 / 17 | R10.10, R10.13 |
| 07 Queue and chairs | 7 / 8 | R11.5: only «pay now or later», which is R10.13 (#174) |
| 08 Shop system and roles | 10 / 16 | R12.1, R12.2, R13.5 service categories, R26.1 and R26.2 custom roles; R26.3 2FA is built but blocked until the owner turns it on |
| 09, 10, 11, 12, 14 | ✅ done | — |
| 13 Referrals | 7 / 10 | R21.5, R21.9 campaigns, R21.10 |
| 15 Admin, security, release | 7 / 24 | admin areas R25.x (R25.6: flags and maintenance built; areas, banners and policy re-consent left), R27.4, R27.7, R27.8, R28.2, performance, tests, backups, release |

## Waiting on another phase

Skipped on purpose; finish each one as soon as the phase it waits for is done (rule in [AGENTS.md §0](AGENTS.md)).

| Requirement | Phase | Waits for | Why |
|---|---|---|---|
| R9.5 Google sign-in name and logo, own auth domain | 05 | the owner | settings in Google Cloud and Supabase, not code |
| R26.3 admin 2FA required | 15 | the owner | built; the owner turns it on |

## Files involved

- Plan: `docs/MASTER_REQUIREMENTS.md` (source of truth), `docs/REMAINING_EXECUTION_PLAN.md`, `docs/PROGRESS_TRACKER.md`, `docs/IMPLEMENTATION_PLAN.md`.
- Rules for agents: `AGENTS.md`, `CLAUDE.md`.
- Database: `supabase/migrations/` (latest `20261212000240_phase_05_onboarding.sql`); find a function's live version with `node scripts/db-map.cjs NAME`.
- Recent code: `src/components/ui.tsx` (shared states, drafts, scroll memory), `src/lib/desk-access.ts` (plan features → desk sections), `src/lib/i18n-en.ts` (English for every screen), `src/components/barber/DeskBooking.tsx`, `src/app/barber/page.tsx`.

## What changed (this round)

- #150 phase 01: design tokens and shared components, English on every client screen (codemod into `t()`), loading / empty / error states, skip link and labels, two tests that keep English and accessibility from slipping.
- #151 phase 02: `plans.features` + `require_feature` is the one entitlements system (`require_tier` reads it); Basic has no money system, one linked person, no auto-accept; plan colours; floating bar on phones, sidebar on computers; scroll position and drafts.
- #152 phase 03: debts on the home numbers, «حجز جديد» from the desk (`shop_desk_book`), walk-ins and desk bookings never count on the plan, each person orders their home cards.
- Phase 12 parts 3–5 (other session, direct to `main`): staff limits on downgrade, prorated upgrades and scheduled downgrades, desk records readable after a downgrade.
- Phase 12 part 6 (R19.11): `plan_payment_history`, numbered paid invoices (`invoices.number`), printable `/barber/plan-invoice/[id]` (browser «Save as PDF»), owner e-mails `receipt` / `refund`, `admin_refund_payment` + `plan_refunds` (locked, audited). Components `PlanPayments.tsx`, `RefundForm` in `AdminDashboard.tsx`.
- Phase 12 part 7 (R20.1, R5.7): a branch = a shop with `shops.main_shop_id`; it runs on the main shop's subscription (`effective_subscription`); extra branch fees (`plans.branch_usd`) are paid to the main period end by one `kind = 'branches'` invoice; `Branches.tsx` in «الاشتراك»; the desk has a shop / branch switcher. Decision taken: the main shop is the one branch Business includes; leaving Business locks the branches (data kept) rather than blocking the downgrade (B-01 in `docs/IMPLEMENTATION_PLAN.md`).
- Phase 12 part 8 (R20.2): «كل الفروع النهارده» (`branches_overview`) and branch managers (`branch_manager_set`) in «الاشتراك»; managers stay inside their branch.
- Phase 12 part 9 (R20.3): `branch_move_worker`, `branch_move_stock`, `branch_set_status` (pause / archive / bring back) with the locked `branch_transfers` log; «نقل بين الفروع» in «كل الفروع النهارده». Closed with it: R6.5, R18.3 (prices per branch), R18.5 (a warehouse per branch), R18.9 (transfers; central buying = the main shop buys and transfers).
- Phase 04: owner card + photo cover / order in «بيانات المحل» (R8.2); bottom bar pins (`prefs.bar`, `pinNav`, R8.6); «فيديوهات الشرح» (`help_videos`, admin «المساعدة», R8.9); barber / owner self-delete with a 30-day recovery period (`account_deletion_start` / `_cancel` / `_status`, cron `flushDueAccountDeletions` in `/api/push/flush`, R8.12, C-11).
- Phase 05: bookings need a priced service (`book`, hints `service_needed` / `service_unpriced`, R9.10; the old «skip» is gone); ready product / drink lists (`item_presets`, R9.15); quick sign-up with a device draft, then the plan (R9.6).
- Docs: `docs/roadmap.md` removed; the feature freeze section removed from `AGENTS.md`; this file added.

## What failed and why

- **Stacked phase PRs conflicted.** Phases 02 and 03 were opened on top of 01 while another session pushed phase 12 to `main`. Each merge to `main` broke the stack, and two migrations collided on a timestamp (renumbered to `…230`, `…232`). **Rule now:** one phase PR at a time, from `main`, merged before the next starts.
- **The signed-in barber desk was not checked in a browser.** Signing in a seed account from a script was blocked in that session. The desk changes are covered by tests only; open `/barber` as a seed owner (`0159999xxxx`, password in `.env.local`) to look.
- Checked live on 2026-12-02: the register matches the code; every migration is applied and every function exists in the live DB; Railway serves `02e447f` / `ff17f20` with phases 01–03 in the build.

## Next step

1. **Phase 08** (started 2026-12-03): R13.2 customer debts (#183, migration 252), R13.6 service manual cost (#184, migration 253), R13.4 custom loyalty (#185, migration 254), R13.5 part 1 categories (migration 255). Next parts: R13.5 options, bundles, price per worker; R12.1 / R12.2, R26.1 / R26.2 custom roles. Phase 06 has only R10.13 left, in the other session's PR #174: its migration `20261212000256_deferred_booking_invoices.sql` clashes with the applied 247 and must be renumbered after the latest before merging.
2. Phase 07 runs in parallel by the owner's choice (2026-12-03). R11.8 is done and verified live (#173, #175, migrations 246 / 247, Railway 8257219511). R11.2 is done and verified live (#176, #177, migrations 248 / 249, Railway 8257521757). R11.4 is done and verified live (#179, migration 250). R11.5: the service timer is live (#181, migration 251); editing services before the invoice and several workers per line already existed; only «pay now or later» is left and it is R10.13 (#174). After #174 merges, check it covers R11.5's pay later and mark R11.5 done. Note: #174 adds `20261212000256_deferred_booking_invoices.sql`, but 247 is already taken and applied (`20261212000247_queue_state_wait_limit.sql`); it must be renumbered after 250 (`node scripts/new-migration.cjs`) before merging. Then phases 08, 13, 15 in order.
3. Not checked in a browser (signed-in screens, tests only): the R11.8 auto close setting and close warning, the shop page «زحمة» state, the chair names / order / states and changing seats, plan invoice page, admin refund form, branches screens and switcher, bar pins, self-delete, the ready lists picker, the new sign-up steps. Open `/barber` as a seed owner to look.

## Owner update — 2026-12-02

Owner updates NEW-01–09 are recorded in the master register. The 2d5b7cc production migration ledger matched all 123 repository migrations, with none pending. Phase 14 PR #163 merged at ba30845 and Railway deployed it as 8237114503. Health, discovery, bookings and the Google route returned 200. Google remains disabled in production. Browser fixtures exercised the ticket reference, queue and worker details. Merchant, live Google settings, native devices, staging and restore drills still need independent verification.

Phase 05: local return-path validation consolidated and shop-name/area draft added. Authentication mechanisms and consent checks use the existing server contracts. The plan selection step from #164 is retained. Verification of the hosted Google tenant remains open.

PR #164 merged while #165 was in CI. The reconciled registration keeps the plan step and uses a per-account, per-tab draft for shop name and area. Device-wide legacy draft keys are cleared on opening registration.

Phase 05 #165 deployed at 1ee2bf8 (Railway 8241356735). Health, login, connect and barber routes returned 200. The 124-migration ledger matched main. Phase 06 begins with R10.13: choose invoice now or later on the accepted-booking card. The current unbilled list covers today only. Changing the historic ticket completion flag needs a separate review of rebooking, customer payment and reports.

Phase 06 #166 is live at 0824139 (Railway 8241537708). Health, barber, and bookings returned 200.

On 2026-12-03 the R10.14 branch completed the request archive with 7/30/90/365-day windows, server-side filters and 50-row pages. Migration 242 keeps the old `shop_request_log` for existing clients. All 474 local tests passed, as did TypeScript, the Next.js build, migration ordering and an isolated browser check of the period, service and barber filters and next/previous page navigation. The local build used fixture configuration, and the public plan fetch logged a network warning while completing.

R10.14 merged in #168 at `5a0523c`. Migration 242 applied, none pending. Railway 8255973297 and public route smoke passed. The history RPC and index exist with authenticated-only execute access.

NEW-09 is Deferred by Owner. Draft #167 was closed without merging and the branch is retained.

R10.3 merged in #169 at `e8db0dc`. All 475 local tests passed, including isolated browser verification. Migration 243 applied and Railway 8256168610 completed with all public route checks passing. The next branch `feat/phase06-booking-acceptance` is R10.6.

R10.6 merged in #170 at `2df3587`. Migration 244 applied, Railway 8256364996 passed four public route checks, and 476 tests and four local plan browser checks passed. Current branch `feat/phase06-booking-cancellation` covers R10.10.

R10.10 tested locally. All 478 tests, TypeScript, Next.js build and migration ordering passed. The isolated browser exercised the required staff reason, cancellation of a called customer, and contact links. Next: PR CI, migration 245, production checks, and R10.13.

R11.8 part 1 (branch `feat/phase07-auto-close`): owner decided auto close means both the hours and the wait limit. Built: `shops.auto_close`, `shops_hours_tick` (pg_cron `ehlaqly-hours`, every minute, acts only on a change of hours so manual control stays), `shop_open_items` and the warning in `OpenSwitch`, setting «القفل التلقائي» in «المحل». 481 tests, TypeScript, build and migration order passed. Two sessions worked phase 06 at the same time on 2026-12-03 and duplicated R10.6 / R10.10 (#171 closed); check open PRs and remote branches before starting a part.

R11.8 part 2 (branch `feat/phase07-wait-limit-close`): `shop_queue_state(shop)` for anyone; the shop page and the desk use it. The old max-wait test only checked the refusal when chairs were busy (`shop_estimate` returns nothing when every chair is off); the new test makes every chair busy for an hour.


2026-12-04: R10.10 is live (#172). R10.13 (#174) reconciled with main through migration 255. The deferred invoice migration is 256 and preserves configurable loyalty. R11.5 depends on the R10.13 production checks.
