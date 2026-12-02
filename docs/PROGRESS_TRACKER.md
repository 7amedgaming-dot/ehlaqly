# Progress tracker

> **Staging is the very last item of every plan** (owner's decision, 2026-12-02): a staging environment, backups with a tested restore, and the rollback plan come after all the other work, right before launch. The ordinary development workflow is documented in `AGENTS.md`.
> **Scope of this 2026-12-02 review:** documentation on a separate branch for review only. This review authorizes no merge, deployment, migration or production database changes.

One line per phase of the master plan. Requirement-level status lives in [`MASTER_REQUIREMENTS.md`](MASTER_REQUIREMENTS.md).
Status words: Pending / In Progress / Implemented / Tested / Blocked. Nothing counts as done without tests.

Last reconciled on 2026-12-02 against `093e94c`. The register has **138 Done, 82 To do (220 total, 62.7%)**. Two of 15 phases have every requirement marked Done. The initial open list was empty. #140, #142 and #143 opened during the review. #142 merged before the final snapshot.

## Step 1 — audit and register

| Item | Status | Evidence |
|---|---|---|
| Read the master plan (sections 3–31) | Recorded in initial audit | #100 and the master register |
| Audit the code against every section | Implemented | `MASTER_REQUIREMENTS.md` |
| Conflicts list for the owner (C-00 … C-16) | Implemented | `MASTER_REQUIREMENTS.md`, "Conflicts" |
| Critical security list (S-01 … S-06) | Implemented | `MASTER_REQUIREMENTS.md`, "Security findings" |
| Owner's decisions on conflicts | Implemented | "the plan wins" (#105); C-09 narrowed by the owner. `IMPLEMENTATION_PLAN.md`, "Decisions" |
| Freeze lifted or plan narrowed (C-00) | Implemented | #105, `AGENTS.md` §0 exception |
| Fix S-01 OTP attempts race (with a failing test first) | Implemented | `src/lib/server/otp-check.test.ts` failed on the old code (10 parallel guesses compared), passes now |
| Fix S-02 rate limits on code-check routes | Implemented | `src/app/api/password/reset/route.ts`, `src/app/api/phone/link/route.ts` |
| Fix S-03 failed tries across codes | Implemented | `TRIES_PER_DAY` in `src/lib/server/otp.ts`; 3 a day (#106) |
| Fix S-04 upload type from the bytes | Implemented | #102, `src/app/api/shop-photo/route.ts` |
| Staging environment (S-05) | Moved to the end | last step before launch (owner's decision, 2026-12-02); needs the owner's Railway / Supabase accounts |
| Backup and restore check | Pending | needs the owner's Supabase plan details |

## Phases

| Phase | Name | Status | Done / Pending / Blocked | Merged | Open PRs | Waiting on |
|---|---|---|---|---|---|---|
| 01 | Design and identity | In Progress | 9 / 5 / 0 | #104, #107, #109 | — | design tokens, full translations, responsive/layout/accessibility audit |
| 02 | Navigation and plans | In Progress | 8 / 8 / 0 | #111, #112 | — | central entitlements, Basic restrictions, navigation, branches |
| 03 | Home and dashboard | In Progress | 6 / 3 / 0 | #124 | — | shortcuts, debts (phase 09) |
| 04 | More and settings | In Progress | 8 / 4 / 0 | #121, #123, #129 | — | R8.12 self-delete (C-11) |
| 05 | Auth and onboarding | In Progress | 13 / 4 / 0 | #110, #122, #125, #130, #133, #135 | — | see the register, R9 |
| 06 | Bookings | In Progress | 12 / 5 / 0 | #108, #113 – #116 | — | filters by service / barber, archive |
| 07 | Queue and chairs | In Progress | 4 / 4 / 0 | #104, #117 – #119 | — | drag and drop, auto close |
| 08 | Shop system and roles | In Progress | 6 / 10 / 0 | #126, #132 changes in main ancestry (PR closed) | — | custom roles, admin audit (phase 15) |
| 09 | POS, invoices, accounts | ✅ Done (2026-12-02) | 24 / 0 / 0 | direct to `main` (16e06fb, CI green) | — | — |
| 10 | Staff and payroll | ✅ Done (2026-12-02) | 9 / 0 / 0 | direct to `main` | — | — |
| 11 | Stock and suppliers | In Progress | 5 / 5 / 0 | `4214c16`, #138, `bba469a`, #142 | — | expiry, warehouses, labels and reports, branch pricing and transfers |
| 12 | Subscriptions and branches | Pending | 4 / 10 / 0 | — | — | after 11 |
| 13 | Referrals and promo codes | In Progress | 7 / 3 / 0 | #128 | — | campaigns |
| 14 | Customer, reviews, FAQ | In Progress | 17 / 3 / 0 | #108, #110, #127, #134 | — | FAQ bot (R24) |
| 15 | Admin, security, performance, release | In Progress | 6 / 18 / 0 | #101, #102, #106, #131 | #140, #143 | 2FA, E2E tests; staging is the last step |

On 2026-12-01 the batch of 13 PRs (#120 and #124–#135) was integrated into `main`. #132 is closed with GitHub reporting `merged=false`. Its head `fc77da6` is an ancestor of the reviewed `main`. Their migrations were renumbered `…139` – `…148` in merge order. «المزيد» keeps the vertical list of #121; the desk search of #132 shows inside its search box.

### Live database

The 2026-12-01 tracker recorded unapplied migrations `…136`–`…148`. Later [deployment evidence](DEPLOYMENT_REPORT.md) records a ledger match through `…159` at `9ae21de` and through `…201` at `1493b42`. The latter includes the Phase 11 inventory migrations. This review read the recorded evidence without connecting to the live database.

## Log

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
| 2026-12-01 | The batch of 13 PRs was integrated; migrations renumbered 139 – 148 | #120, #124 – #135 |
| 2026-12-02 | Review fixes (trial kept on early payment, staff pay hidden from managers), one receipt per order (R19.5), plan end reminders (R19.6), booking window per shop (R10.4), admin plan limits (R5.10), smaller header logo (R3.2); register as a checklist | direct to `main` |
| 2026-12-02 | Phase 09: split payment (R14.7), credit and debts with collection (R14.8) | direct to `main` |
| 2026-12-02 | Phase 09: returns as credit notes with restock and refund (R15.7); edit an invoice keeping the original (R15.6); managers may void older invoices | direct to `main` |
| 2026-12-02 | Phase 09 finished: line price / discount / worker, promo codes, staff cap, tips, own accounts, held carts, barcodes, one number sequence per business, paper sizes, address and closing message, PDF and batch print with a reprint log, expense photos and review, net profit summary, Excel, closed periods | direct to `main` |
| 2026-12-02 | Phase 10 part 1: worker record and status (R17.1), advance in instalments and tips per worker (R17.6) | direct to `main` |
| 2026-12-02 | Phase 10 part 2: pay types, cycles and versions from a month (R17.3); commissions by kind, before / after discount, tiers, split lines, paid invoices only (R17.4) | direct to `main` |
| 2026-12-02 | Phase 10 part 3: schedules, lateness, overtime, absent days, leave with approval, logged attendance fixes (R17.5) | direct to `main` |
| 2026-12-02 | Phase 10 part 4 (register marked complete): pay slips approve / pay / print and final settlement (R17.7); the worker's own «فلوسي» with leave and advance requests (R17.8) | direct to `main` |

## Reconciliation checkpoint (2026-12-02)

| Revision | Requirements and outcome | Evidence |
|---|---|---|
| `9ae21de` | Historical baseline: 135 Done, 85 open. Phases 09 and 10 complete in the register | [CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46766835965) |
| `4214c16` | Phase 11 part 1: R18.3/R18.4 advanced with atomic catalog saves, packing units, and stock damage/loss. Variants, branch prices and expiry remain open | [CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46785066655) · [Test report](TEST_REPORT.md) |
| `1493b42` | [#138](https://github.com/mediazone2025-web/ehlaqly/pull/138) completed R18.8. Freight allocation, receipt retry, weighted-average cost and valuation advance R18.6 and R18.10 | [PR CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46795576220) · [Main CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46795859430) |
| `4264358` | [#139](https://github.com/mediazone2025-web/ehlaqly/pull/139) records deployment evidence for `1493b42`. 136 Done, 84 open | [CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46796223851) · [Deployment evidence](DEPLOYMENT_REPORT.md) |
| `bba469a` | R18.3 advances with one SKU per product variant and historical receipt names preserved. Branch pricing remains open. Counts remain 136/84. Main CI passed with 416 tests | [Main CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46797368619) · [Test report](TEST_REPORT.md) |
| `093e94c` | [#142](https://github.com/mediazone2025-web/ehlaqly/pull/142) merged, completing R18.6/R18.7. Initial head `4179a08` conflicted. The author's update `d5cd6b2` resolved the conflict and passed 418 tests, TypeScript, build and migration ordering | [Integrated PR CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46797858936) · [Main CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46798128083) |

### Open implementation PRs at the reconciliation snapshot

| PR | Requirement coverage | CI and integration |
|---|---|---|
| [#140](https://github.com/mediazone2025-web/ehlaqly/pull/140) | R26.2 partial (five named platform roles, custom pending), R26.3 MFA/step-up with activation pending, R26.4 protected admin audit log, S-06 | GitHub marks the file merge clean. [Original CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46797097499) passed 419 tests on the earlier base. Its migration shares the timestamp `20261212000202` with catalog variants on `main` |
| [#143](https://github.com/mediazone2025-web/ehlaqly/pull/143) | R25.6 partial: feature flags and maintenance mode. Areas, banners and policy re-consent remain open | Stacked on #140. GitHub can merge the files, but [CI failed](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46797598720) on duplicate migration timestamps (421 passed, 1 failed); build skipped |

Coordinate the order across the two remaining PRs. #142's `…210` is now on main. Assign fresh unique timestamps after it to the remaining migration files in dependency order. Validate the final combined revision before considering release.

GitHub Actions logs for #138 and `4264358` show 415 passing tests across 51 files. TypeScript and Next.js build passed. The migration-order step passed on the PR and is configured to skip push runs. Signed-in owner browser checks, independent PostgreSQL concurrency, and release readiness remain unverified.

See the [82 remaining IDs and acceptance criteria](REMAINING_EXECUTION_PLAN.md). Phase 11 has five open IDs. Branch-dependent work remains coordinated with Phase 12.
