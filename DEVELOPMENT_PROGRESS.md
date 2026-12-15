# DEVELOPMENT_PROGRESS — Ehlaqly

Short status board. The detailed sources stay: `docs/MASTER_REQUIREMENTS.md` (every requirement), `HANDOFF.md` (latest state), plan docs per work stream. Update the table when a stream moves.

Last verified: **2026-12-15**, `main` `6181f82`.

## Overall

| Measure | Value | Source |
| --- | --- | --- |
| Master requirements done | 231 of 238 rows ✅ (≈ 97%) | `docs/MASTER_REQUIREMENTS.md` |
| Ehlaqly 2.0 owner decisions | 89 of 92 done; 76 Apple deferred, 81 GPS on device partial, 72 cancelled | `docs/IMPLEMENTATION_STATUS.md` |
| Tests | 887 Vitest tests green; E2E green in CI | `TESTING_REPORT.md` |
| Databases | Production and Staging: all migrations applied | `TESTING_REPORT.md` |
| Commercial launch readiness | **Not ready**: owner gates below | — |

Honest estimate: the product (customer booking, barber desk, POS, admin, plans with manual payment) is about **90–95% built**. Launch readiness is lower because the remaining items need the owner (accounts, keys, devices, money decisions).

## Work streams

| Stream | State | Left |
| --- | --- | --- |
| Customer app (explore, shop page, booking, queue, chat, reviews) | Done, live | Signed-in Staging walkthrough done 2026-12-15 (booking → accept → serve → receipt → review) |
| Barber desk + Smart Home A–E | Done, live | F: plan/role matrix, branch switching, signed-in visual review |
| Admin 3.0 A3.1–A3.11 | Most merged | A3.7 money rules live (#499, `86f8ec0`); A3.10 analytics snapshot live (#497, `a7f80ac`); A3.6 needs the owner's money definitions |
| Admin OS 4.0 (treasuries, follow-ups) | A4-01…A4-06 merged | Live on production `6181f82`; partial settlements, reconciliation, month close |
| Subscription V2 | Private schema, gate **OFF**; catalog, pins, paid periods, quota, add-on quote | Phase 12 (#501): protected checkout, add-on orders, cutover; then #368 UX |
| Manual payment (Vodafone Cash / InstaPay) | Live; proof = phone + screenshot (#500) | — |
| Paymob, Google Places, Firebase push, Meta Pixel | Code present, OFF | Owner keys |
| Android (Capacitor) / iOS | Shell builds in Actions | Play closed test 12 people × 14 days; iOS not submitted |

## Launch gates (owner)

1. #356 P0: real Google/phone re-registration check after deletion.
2. R9.5: Google sign-in branding (Google Cloud + Supabase settings).
3. R27.8 / R31.2: signed-in Staging acceptance and the owner's release yes.
4. R28.2: remove seed test data (`node scripts/seed-dev.cjs --remove`) only at launch, after backup.
5. R30.1: Supabase Pro + backups at the first paying shop (nightly encrypted `pg_dump` already runs).
6. BC.10: Firebase service account for Android push.
7. Play Console closed test.

## Log

- 2026-12-15: full review session. Local checks all green, both DBs current, public production smoke + mobile walkthrough OK. Added this file, `TESTING_REPORT.md`, `BUG_REPORT.md`. No code change; no deploy (no Railway access).
- 2026-12-15: Railway Production confirmed ACTIVE on `6181f82` (#500); B-05 closed.
- 2026-12-15: B-02 released (#504, `cd0a8b1`): shop page 11 → 4 requests on open; migration on Staging + Production, deployed.
- 2026-12-15: #497 (A3.10) refreshed from main, merged `a7f80ac`, deployed.
- 2026-12-15: #499 (A3.7) taken over, migration renamed to sort last, merged `86f8ec0`, migrations Staging + Production after backup, deployed.
- 2026-12-15: signed-in Staging walkthrough (customer, owner, admin) with seed accounts: full booking cycle and the A3.7 / A3.10 admin screens work; no errors, no new bugs.
- 2026-12-15: Staging second pass: Basic-plan owner, worker role and the #508 finance workspace checked; one small open item (B-06 stale counter).
- 2026-12-15: B-06 fixed (#518), checked on Staging, live on Production with #528.
- 2026-12-15: #356 verified on Staging (SQL checks + live delete and phone re-registration); Google re-registration and the Production tombstone decision remain.
- 2026-12-15: Smart Home F: desk open requests cut (Pro 33 → 26, worker 30 → 22) in #539; live.
