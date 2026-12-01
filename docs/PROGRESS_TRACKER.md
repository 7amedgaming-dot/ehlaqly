# Progress tracker

One line per phase of the master plan. Requirement-level status lives in [`MASTER_REQUIREMENTS.md`](MASTER_REQUIREMENTS.md).
Status words: Pending / In Progress / Implemented / Tested / Blocked. Nothing counts as done without tests.

Last update: 2026-12-01.

## Step 1 — audit and register

| Item | Status | Evidence |
|---|---|---|
| Read the master plan (sections 3–31) | Implemented | this PR |
| Audit the code against every section | Implemented | `MASTER_REQUIREMENTS.md` |
| Conflicts list for the owner (C-00 … C-16) | Implemented | `MASTER_REQUIREMENTS.md`, "Conflicts" |
| Critical security list (S-01 … S-06) | Implemented | `MASTER_REQUIREMENTS.md`, "Security findings" |
| Owner's decisions on conflicts | Pending | `IMPLEMENTATION_PLAN.md`, "Decisions" |
| Freeze lifted or plan narrowed (C-00) | Blocked | `AGENTS.md` §0 |
| Fix S-01 OTP attempts race (with a failing test first) | Implemented | `src/lib/server/otp-check.test.ts` failed on the old code (10 parallel guesses compared), passes now |
| Fix S-02 rate limits on code-check routes | Implemented | `src/app/api/password/reset/route.ts`, `src/app/api/phone/link/route.ts` |
| Fix S-03 failed tries across codes | Implemented | `TRIES_PER_DAY` in `src/lib/server/otp.ts` |
| Staging environment (S-05) | Pending | needs the owner's Railway / Supabase accounts |
| Backup and restore check | Pending | needs the owner's Supabase plan details |

## Phases

| Phase | Name | Status | Waiting on | Requirements |
|---|---|---|---|---|
| 01 | Design and identity | Blocked | C-00 | R3.*, R4.* |
| 02 | Navigation and plans | Blocked | C-00, C-02, C-03 | R5.*, R6.* |
| 03 | Home and dashboard | Blocked | C-00, phase 02 | R7.* |
| 04 | More and settings | Blocked | C-00, C-11 | R8.* |
| 05 | Auth and onboarding | Blocked | C-00, S-01, S-02 | R9.* |
| 06 | Bookings | Blocked | C-00, C-16, phase 02 | R10.* |
| 07 | Queue and chairs | Blocked | C-00, C-12, phase 02 | R11.* |
| 08 | Shop system and roles | Blocked | C-00 | R12.*, R13.*, R26.* |
| 09 | POS, invoices, accounts | Blocked | C-00, C-14, staging | R14.*, R15.*, R16.* |
| 10 | Staff and payroll | Blocked | C-00, staging | R17.* |
| 11 | Stock and suppliers | Blocked | C-00, staging | R18.* |
| 12 | Subscriptions and branches | Blocked | C-00, C-06, C-07, C-08, C-15, staging | R19.*, R20.* |
| 13 | Referrals and promo codes | Blocked | C-00, C-03, C-04, C-05, C-05b | R21.* |
| 14 | Customer, reviews, FAQ | Blocked | C-00, C-09, C-10, C-13 | R22.*, R23.*, R24.* |
| 15 | Admin, security, performance, release | Blocked | C-00 (the security parts are allowed now) | R25.*, R27.*–R31.* |

## Log

| Date | What | PR |
|---|---|---|
| 2026-12-01 | Step 1: audit, register, plan, tracker. Docs only | #100 |
| 2026-12-01 | S-01, S-02, S-03: OTP tries taken atomically; per-phone and per-IP limits on code checks; daily try budget per phone | (security PR) |
