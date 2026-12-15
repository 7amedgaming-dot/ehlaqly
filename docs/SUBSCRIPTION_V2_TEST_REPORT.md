**V2 cutover preflight — 2026-12-15 Cairo:** `scripts/subscription-v2-cutover-preflight.sql` executed read-only in both environments. Production: 3 pending invoices, all with resolved versions and no quote drift; 62 eligible shops, 20 missing current preparation pins, projected fresh capture covers 62/62. Staging: 2 pending invoices, all resolved with no quote drift; 13 eligible shops, 6 missing current preparation pins, projected capture covers 13/13. Both: zero malformed plan snapshots, missing baseline versions, invalid bounds, stale effective existing pins or paid periods; gate OFF. Existing private pins are stale by coverage, so activation must fail closed until fresh capture and exact reconciliation under billing-write exclusion. Projection is not an executed capture or concurrency/settlement test. No database writes. Do not activate V2 or modify live prices. #368 remains deferred. Main CI 49471428066 in progress at last read; no new app tests or deployment performed.

**Subscription V2 priority — 2026-12-15 Cairo:** owner directed focus to new plans/subscriptions first, then subscription/payment UX (#368). Read-only preflight `scripts/subscription-v2-release-preflight.sql` ran in Staging and Production: all eight boolean checks TRUE (six private drafts' actual server monthly/annual quotes, booking/staff/shop limits; six add-on prices; System Only chairs=20; Business extra branch 1500; drafts hidden; gate OFF; zero selected offers; four active legacy plans). No prices, public offers, invoices, payment settings or data changed. Next feature slice: atomic cutover reconciliation and version-bound checkout/legacy invoice safety while OFF, then add-on settlement/branch slots/quota lifecycle and regression; do not start #368 UI until catalog and checkout readiness is demonstrated. UI source `src/components/barber/Subscribe.tsx` already uses plans_public, plan_status, plan_change_quote, plan_order, coupon_check and configured payment targets; preserve those server contracts, no hardcoded prices or payment numbers. #487 and #491 merged by another session; #483 superseded by #493 (fresh CI pending at read). main `5859014460a920c03fad24f125dc68ad1e3436f5`; Staging deployment `6657b969-1474-46a8-9bfb-dd2b32e03aa1` SUCCESS, Production still `3ce5204`. Treasury migration `20261215050134_platform_treasuries_ui.sql` missing in both DBs at audit; main CI 49471428066 pending. Resolve guarded rollout first. Git checkout DNS failed again; no local app tests or new deployment. #356 stays open. No V2 activation or full release claim.

# Subscription V2 — test report
2026-12-12, phase 01 only.
| Check | Result |
|---|---|
| GitHub repo discovered and README/AGENTS/HANDOFF/plan.md inspected | PASS |
| Supabase staging and production aggregate preflight SQL | PASS (same query in both environments) |
| Active catalog match across environments | PASS: start 500 EGP/500 accepted people, pro 1000/2000, chain 5000/unlimited + extra branch 1000, system 150/no online booking; inactive salon retained |
| Subscription/invoice exposure | PASS for discovery: staging 7 subscription rows, 3 invoices; production 41 trial subscription rows, 2 pending invoices; protect these from repricing |
| Branch state counts | 0 active/paused/archived children in each at query time |
| RLS enabled for six existing tables | PASS for enabled flag only (not proof of correct tenant policies) |
| SQL dependency scan | 62 functions in each; lexical inventory, not exhaustive indirect dependency graph |
| Live function review | month_key uses Africa/Cairo calendar month; ticket_limit reads plan_for_shop, which applies shop overrides; plans_public only active catalog; current branch_fee_lines charges all active children |
| App tests, tsc, lint, build, E2E, CI, migration and deployed verification | NOT RUN/NOT VERIFIED |
No write to Supabase, no customer data exported, no migration, no activation. Re-run preflight before changes and after staging rollout. GitHub draft PR is not a release.

## Phase 02a — private catalog (2026-12-12)
- Migration commit 3e22d5d: `subscription_v2.plan_versions`, private schema, no public plan/RPC change, legacy snapshots and six inactive draft records. Existing pricing units preserved. New manifest entry tracks exact migration blob; generated public type file unchanged because migration only touches private schema. Actual regeneration remains pending.
- Staging: executed the exact committed migration and assertions inside a single BEGIN/ROLLBACK transaction. All assertions passed: exact legacy catalog snapshots; six draft prices, quotas, worker limits and included shops (Business 3 and 1,000 each), proposed extra branch 1,500; inactive/hidden draft; System Only hidden/no requests; RLS and no schema/table/function access for anon/authenticated/service_role; UPDATE and DELETE rejected; active draft rejected. Final SELECT confirmed no schema remained. Separate post-check in both staging and production confirmed no schema and old public catalog intact.
- Added 3 PGlite regression tests to src/lib/db.billing.test.ts (20e3a191). Full suite and CI not yet verified; no persistent migration or deployment.
- Per-subscription pinning, invoice snapshots, effective version lookup and cutover still unimplemented. Do not change the live catalog.

## Phase 02b-1 — legacy candidates (2026-12-12)
- Reconciled main d7cc8d0 into feature branch with both histories (77760b6); no changes to main.
- Added private migration `20261212133741_subscription_v2_legacy_candidates.sql`: release gate fixed OFF, shop-specific candidates including existing overrides/branch state, first-observed pending quote snapshots, repeated capture and drift report; no payment secrets in snapshots. Existing public billing functions unchanged.
- Staging rollback-only test of both exact migrations and `scripts/subscription-v2-legacy-checks.sql`: passed. Verified candidate counts/effective plan match, pending quote fidelity, UTC canonical serialization across Cairo timezone, repeat capture with no duplicate/drift, private ACL, all four RLS tables, disabled gate. One intermediate syntax error from a dollar delimiter was corrected and final test passed.
- Independent read-back: V2 schema absent and four live plan prices/limits unchanged in staging and production.
- Added 2 PGlite tests for synthetic override, quote drift and disabled gate; manifest updated. Full CI run 48980980900 on 048ed990 was in progress at observation, not a pass. Fresh CI on final head required.
- No live entitlement pin, quote settlement changes, customer UI, persistent migration, merge or deployment. Final capture/reconciliation must happen in controlled cutover; candidates are not source of truth.

- CI 48980980900 failed at TypeScript TS2345 (untyped PGlite query rows in the 02a test). Added explicit row type in 6ea8b7b; fresh CI required. Migration ordering, dependency installation and npm audit passed on that failed run. Lint/Vitest/build/E2E were skipped.

## Phase 02b-2a — period-bounded version pins (2026-12-12)
- Previous corrected head 4ca454f passed full CI run 48981163178.
- Added `20261212134503_subscription_v2_entitlement_pins.sql` (b068d84): private per-shop version pins with business binding, valid-from/until, legacy trial/paid/grace bounds, explicit RLS/ACL revocation, preparation blocked on changed pending quotes. Existing `plan_for_shop(uuid,text)` signature/grants preserved, version lookup gated OFF; existing override path preserved. No billing writers, checkout, settlement or branch fee changes.
- Exact three migrations executed in a rollback-only staging transaction with `scripts/subscription-v2-pin-checks.sql`: nonempty pin capture, exact snapshot, wrong-plan and expiry rejection, OFF equivalence, no API role access, RLS passed.
- Separate rollback-only staging simulation: changed only a transaction-private pin, simulated gate ON inside the transaction, confirmed `plan_for_shop` and `ticket_limit` use the pinned quota; gate OFF and expired pin use original quota. Rollback verified. The gate remains hard-disabled in committed SQL.
- Independent read-back: V2 schema absent and current four live plans unchanged in staging and production.
- Added 2 PGlite regression tests and updated manifest (0180b23). CI run 48981612690 in progress at observation; verify final-head CI. Public type regeneration still pending.
- Remaining: pin lifecycle for renewals, scheduled plan changes/reward extensions, future effective-time callers, all direct catalog reads, invoice version linkage and cutover locking/quote reconciliation. No runtime activation, no persistent DB changes, no merge or deploy.

## #350 verified merge and deployment (2026-12-12)
- Exact-head CI 48981857189 green; squash a5639ed. Staging/prod Railway SUCCESS on that SHA (a0ba65c2 / 72a5c807). All three migrations verified in each custom ledger. Six inactive drafts, five private RLS tables, API roles denied, old public catalog count 4, gate false. Staging 7 pins / 2 pending snapshots; production 42 pins / 2 pending snapshots at readback. No customer repricing. Staging advisors report INFO no RLS policies for intentionally private tables; other pre-existing public function warnings remain separate.
- Backup artifact Dec 11 and prior restore drill verified in records. Existing workflow excluded new private schema; new branch adds schema to backup and checks table count. No new backup/restore run verified.
## Phase 02b-2b-1 — invoice observations
- 20261212135837_subscription_v2_invoice_versions.sql: immutable private quote observations captured at order INSERT, backfill pending first observed terms, nullable baseline revision for changed catalog, gate-aware drift guard. Gate OFF.
- Staging exact migration + scripts/subscription-v2-invoice-checks.sql rollback-only passed (pending count, quote capture, immutable update, drift blocked in simulated gate, no exposed roles, RLS; rolled back and gate false). PGlite tests added; full CI not yet run. No persistent rollout of fourth migration.

- PR #355: merged main updates #354, #353 and #352 into work branch. CI 48983939828 had 764/765 tests pass; sole failure missing invoice_version_review ErrorCode. Correction 6708907 verified on branch. Fresh CI required. No fourth migration applied yet. Generated public types after #350 match both deployed projects (normalizing PostgREST version).

## #355 merge and deployment
- CI 48984386682 passed; squash 0493f77. Fourth migration applied on staging then production; two pending invoice observations each, gate false, four public plans, private access denied. Railway staging d481a9a6 and production 809220e6 SUCCESS; production healthy.
## 02b-2b-2a versioned offers
- 20261212142303_subscription_v2_versioned_offers.sql: no released selection seeded; private version quote and selected offer validation; gated public quote and checkout revision capture. No public changes while OFF. Rollback-only staging assertion script passed for all six monthly/annual draft values, old pinned quota, new invoice revision/terms, mismatched catalog refusal and ACL. First simulation failed due to composite SELECT assignment in test, corrected and reran successfully. Fifth migration not applied. Two PGlite tests added, full CI not yet verified.

## #357 release
CI 48985385999 succeeded; merged 09765e54; fifth migration applied both DBs, gate false, selected offers 0 and four public plans. Staging deployment successful, production deployment initiated.
## Paid periods
20261212143606_subscription_v2_paid_periods.sql: actual settle_invoice tested with future renewal inside staging rollback, old quota before boundary, 1000 at boundary, wrong plan rejected, repeat settlement idempotent, private ACL. Passed; rolled back, gate false. Two PGlite regressions; full CI pending. Grace/rewards/branch and other lifecycle paths not complete.

## Latest verification / blocker
CI 48986572924 failed twice before any job steps were recorded; both job log downloads returned 404 BlobNotFound. Rerun failed jobs was successful as a request, but the new attempt failed with the same symptom. No full CI pass. #357 production build initially failed to download Railway railpack-v0.46.1; redeploy 9e88b65e-a829-4bed-b767-02d004401f5b succeeded on 09765e54, production online with 1 replica and no active warnings/criticals. Do not merge #360 without full green CI.

## Quota capacity follow-up (2026-12-12)
- 20261212151211_subscription_v2_quota_capacity.sql: draft six add-on prices; branch/shop-specific month-bound credits with unique purchase IDs and no public grant writer. Existing shop_usage remains authoritative and locked; V2 counts group as one atomic increment of its member count. Gated book rejects new requests beyond remaining capacity; gated take_tickets checks combined capacity and records 70/90/100 alerts once per shop/month, highest alert per operation. Legacy behavior unchanged while OFF. QR continues current counting rule; clarify before release. No add-on payment checkout/approval or UI implemented.
- Exact pending paid-period and quota migrations plus scripts/subscription-v2-quota-checks.sql ran in rollback-only staging. Passed six draft rows, capacity/group bounds, usage unchanged after refusal, all three thresholds/no duplicate, simulated extra credits, another shop isolation, month expiry, unique purchase ID and private access. First fixture omitted required set_by, corrected and reran successfully. No production data change. Two PGlite tests added for usage and actual book gate; full CI and multi-connection concurrency tests remain unverified.
- CI across #358/#359/#360 fails before any recorded steps; issue #361 still open with no comments as checked. Do not bypass CI or apply sixth/seventh migration before green exact-head CI. No commercial activation.
