# Subscription V2 — handoff
2026-12-12. #350/#355/#357 merged; five migrations applied on both DBs. Gate hard OFF. Phase 02b-2b-2b-1 paid periods coded and staging rollback-tested; remaining lifecycle and phases 03–12 open.
## Verified release
- #357 full CI 48985385999 passed; merged 09765e54e6711cee3fe6ed0e96e51071b996be6a. Migration 20261212142303_subscription_v2_versioned_offers.sql applied in both databases, verified ledger=1, selected offers=0, gate=false, public plans=4. Railway staging 96849b1d SUCCESS; production deployment 2ca13e57 initiated (recheck status).
- #355 and earlier verified in prior report. Backup workflow now covers private schema; new backup/restore verification still required.
## Current branch
feature/subscription-v2-paid-periods from 09765e54. Migration 20261212143606_subscription_v2_paid_periods.sql (5602420): private paid period records tied to approved invoice version, gated capture on actual settlement; explicit period boundaries; timestamp-aware plan_for_shop and ticket_limit resolver. Prepaid same-key renewal keeps old pin until start; future paid period wins at its start. Branch-fee invoice excluded. Gate OFF, no historical backfill or customer repricing. Staging exact migration/actual settle_invoice assertions passed in rollback-only test (52ffedf), including old and new limit, wrong plan, repeat settlement, ACL; no persistent sixth migration. PGlite tests and manifest added, CI pending.
## Next exact step
Coordinate concurrent PR #358 and recheck main. Full CI before merge. Complete lifecycle: reward/grace extension, scheduled downgrade and immediate upgrade regression, branch inheritance, proration from pinned prior version, admin edits, direct catalog reads and atomic version selection/quote locking. Paid interval resolver is NOT complete for grace/rewards and branches. Keep commercial release OFF. Then quota/add-ons/branches/alerts/UI/admin and final transition/backup/restore approval.
## Blockers
No release activation until commercial proposals and transition policy approved. Existing prices remain. No new backup/restore verified. Full CI for paid-period change pending. All six draft plans are not yet customer-orderable. No production activation.

## Latest verification / blocker
CI 48986572924 failed twice before any job steps were recorded; both job log downloads returned 404 BlobNotFound. Rerun failed jobs was successful as a request, but the new attempt failed with the same symptom. No full CI pass. #357 production build initially failed to download Railway railpack-v0.46.1; redeploy 9e88b65e-a829-4bed-b767-02d004401f5b succeeded on 09765e54, production online with 1 replica and no active warnings/criticals. Do not merge #360 without full green CI.
