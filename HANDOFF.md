# HANDOFF

Where the work stands, for the next person or AI session. **Read it first; update it at the end of every session** (rules in [AGENTS.md §0](AGENTS.md)).

Last updated: 2026-12-02, phase 12 part 8 (R20.2) — the session that continues phases 12 and 11.

## The goal

Finish the owner's master plan (15 phases, 220 requirements in [`docs/MASTER_REQUIREMENTS.md`](docs/MASTER_REQUIREMENTS.md)) to production standard, so احلقلي can launch and be sold to barber shops:
- every requirement built in the database first (SQL functions + RLS), then the UI;
- tested (DB tests in `src/lib/db.billing.test.ts`), with CI green;
- merged one phase at a time, migrations applied to the live DB after each merge;
- staging, backups and the rollback plan come last, after everything else.

## Where things stand

- Register: **169 / 220 done**. The live DB has every migration on `main` applied (`node scripts/db-migrate.cjs --check`: none pending).
- Phase work runs **one PR at a time** from `main`. No phase PR is open now.
- The phase 12 session was stopped by the owner on 2026-12-02 after part 5 (`02e447f`). A new session continues phase 12 (part 6 = R19.11), then branches (R20.1 – R20.3), then the phase 11 and 02 items waiting on branches.

| Phase | State | Left |
|---|---|---|
| 01 Design and identity | ✅ done (#150) | — |
| 02 Navigation and plans | 15 / 16 (#151, phase 12 part 7) | R6.5: waits for branch management (phase 12 R20.2, R20.3) |
| 03 Home and dashboard | ✅ done (#152) | — |
| 04 More and settings | 8 / 12 | R8.2 shop data on one screen, R8.6 customise, R8.9 help (FAQ bot now exists), R8.12 barber self-delete with a recovery period (C-11) |
| 05 Auth and onboarding | 13 / 17 | R9.5 Google consent branding and own auth domain (owner's Google Cloud / Supabase settings), R9.6 quick sign-up with autosave, R9.10 no booking without a price or time, R9.15 ready product and drink lists |
| 06 Bookings | 12 / 17 | R10.3, R10.6, R10.10, R10.13, R10.14 (filter by service / barber, archive) |
| 07 Queue and chairs | 4 / 8 | R11.2 chair states, R11.4 drag and drop, R11.5 service timer, R11.8 per-branch queue and close warning |
| 08 Shop system and roles | 7 / 16 | R12.1, R12.2, R13.2, R13.4 points, R13.5 service categories, R13.6, R26.1 and R26.2 custom roles; R26.3 2FA is built but blocked until the owner turns it on |
| 09, 10, 14 | ✅ done | — |
| 11 Stock and suppliers | 7 / 10 | R18.3, R18.5, R18.9: need branches |
| 12 Subscriptions and branches | 13 / 14 | R20.3 moves, pause, archive |
| 13 Referrals | 7 / 10 | R21.5, R21.9 campaigns, R21.10 |
| 15 Admin, security, release | 7 / 24 | admin areas R25.x (R25.6: flags and maintenance built; areas, banners and policy re-consent left), R27.4, R27.7, R27.8, R28.2, performance, tests, backups, release |

## Waiting on another phase

Skipped on purpose; finish each one as soon as the phase it waits for is done (rule in [AGENTS.md §0](AGENTS.md)).

| Requirement | Phase | Waits for | Why |
|---|---|---|---|
| R6.5 branch management inside the system | 02 | phase 12 R20.3 | branches, billing and central view exist; moves, pause and archive come with R20.3 |
| R11.8 queue per branch, part of it | 07 | phase 12 R20.2 | the queue per branch needs branches |
| R18.3 prices per branch | 11 | unblocked by R20.1 | each branch is a shop with its own `shop_items` prices; check and close after R20.3 |
| R18.5 several warehouses | 11 | unblocked by R20.1 | a branch's stock is its own warehouse; close with R18.9 |
| R18.9 branch stock transfers, central buying | 11 | phase 12 R20.3 | needs two branches |
| R9.5 Google sign-in name and logo, own auth domain | 05 | the owner | settings in Google Cloud and Supabase, not code |
| R26.3 admin 2FA required | 15 | the owner | built; the owner turns it on |

## Files involved

- Plan: `docs/MASTER_REQUIREMENTS.md` (source of truth), `docs/REMAINING_EXECUTION_PLAN.md`, `docs/PROGRESS_TRACKER.md`, `docs/IMPLEMENTATION_PLAN.md`.
- Rules for agents: `AGENTS.md`, `CLAUDE.md`.
- Database: `supabase/migrations/` (latest `20261212000237_branch_management.sql`); find a function's live version with `node scripts/db-map.cjs NAME`.
- Recent code: `src/components/ui.tsx` (shared states, drafts, scroll memory), `src/lib/desk-access.ts` (plan features → desk sections), `src/lib/i18n-en.ts` (English for every screen), `src/components/barber/DeskBooking.tsx`, `src/app/barber/page.tsx`.

## What changed (this round)

- #150 phase 01: design tokens and shared components, English on every client screen (codemod into `t()`), loading / empty / error states, skip link and labels, two tests that keep English and accessibility from slipping.
- #151 phase 02: `plans.features` + `require_feature` is the one entitlements system (`require_tier` reads it); Basic has no money system, one linked person, no auto-accept; plan colours; floating bar on phones, sidebar on computers; scroll position and drafts.
- #152 phase 03: debts on the home numbers, «حجز جديد» from the desk (`shop_desk_book`), walk-ins and desk bookings never count on the plan, each person orders their home cards.
- Phase 12 parts 3–5 (other session, direct to `main`): staff limits on downgrade, prorated upgrades and scheduled downgrades, desk records readable after a downgrade.
- Phase 12 part 6 (R19.11): `plan_payment_history`, numbered paid invoices (`invoices.number`), printable `/barber/plan-invoice/[id]` (browser «Save as PDF»), owner e-mails `receipt` / `refund`, `admin_refund_payment` + `plan_refunds` (locked, audited). Components `PlanPayments.tsx`, `RefundForm` in `AdminDashboard.tsx`.
- Phase 12 part 7 (R20.1, R5.7): a branch = a shop with `shops.main_shop_id`; it runs on the main shop's subscription (`effective_subscription`); extra branch fees (`plans.branch_usd`) are paid to the main period end by one `kind = 'branches'` invoice; `Branches.tsx` in «الاشتراك»; the desk has a shop / branch switcher. Decision taken: the main shop is the one branch Business includes; leaving Business locks the branches (data kept) rather than blocking the downgrade (B-01 in `docs/IMPLEMENTATION_PLAN.md`).
- Phase 12 part 8 (R20.2): «كل الفروع النهارده» (`branches_overview`) and branch managers (`branch_manager_set`) in «الاشتراك»; managers stay inside their branch.
- Docs: `docs/roadmap.md` removed; the feature freeze section removed from `AGENTS.md`; this file added.

## What failed and why

- **Stacked phase PRs conflicted.** Phases 02 and 03 were opened on top of 01 while another session pushed phase 12 to `main`. Each merge to `main` broke the stack, and two migrations collided on a timestamp (renumbered to `…230`, `…232`). **Rule now:** one phase PR at a time, from `main`, merged before the next starts.
- **The signed-in barber desk was not checked in a browser.** Signing in a seed account from a script was blocked in that session. The desk changes are covered by tests only; open `/barber` as a seed owner (`0159999xxxx`, password in `.env.local`) to look.
- Checked live on 2026-12-02: the register matches the code; every migration is applied and every function exists in the live DB; Railway serves `02e447f` / `ff17f20` with phases 01–03 in the build.

## Next step

1. **Phase 12 branches**, one part per PR: R20.1 (part 7) and R20.2 (part 8) done. Next R20.3: move staff and stock between branches with history, pause and archive.
2. Then the items waiting on branches, before the next phase: R6.5 (phase 02), R18.3 branch prices, R18.5 warehouses, R18.9 transfers (phase 11), R11.8 queue per branch (phase 07).
3. Then phase 04 → 08 in order, one PR each.
4. Not checked in a browser: the plan invoice page and the admin refund form (signed-in screens). Open `/barber` → «الاشتراك» → «مدفوعاتك» as a seed owner after a confirmed payment.
