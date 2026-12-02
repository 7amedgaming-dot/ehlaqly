# Rollback plan — readiness draft
Baseline: `093e94c`, 2026-12-02. Not an executed recovery drill. Repository documents say Railway deploys each push to main and staging is deferred; obtain owner authorization and verify actual configuration before any release or recovery. No production database operations are authorized by this document.

## Before release
- Record current application commit, deployment identifier and migration ledger through authorized read-only checks.
- Identify schema compatibility between old and new app versions, migration dependencies, and operations with irreversible data effects.
- Ensure a usable encrypted backup, restricted access, recovery point and recovery time objectives agreed with the owner; confirm restoration in an isolated environment.
- Verify TypeScript, Vitest, build, migration ordering, security and money tests on isolated data.
- Document forward-fix or explicit reversible migration for each change; do not modify already-applied migrations.

## Phase 11 compatibility

The repository records migrations `…200` and `…201` through the deployment of `1493b42`. Migration `…201` retains the `acc_purchase_add` signature. A candidate application rollback would preserve the additive schema and movement history. Validate behavior with purchases and counts already recorded, including valuation and stock reconciliation, before using this recovery option. The subsequent #142 adds migration `…210` for orders, returns and supplier statements. Include existing partial receipts and returns in compatibility checks. See [deployment evidence](DEPLOYMENT_REPORT.md).

## Stop conditions
Failed critical checks, migration mismatch, unauthorized data exposure, negative stock, duplicated invoice/commission, or material financial reconciliation failures. Halt additional releases and involve the owner.

## Recovery sequence (requires separate authorization)
1. Capture failure evidence and timestamps; protect customer/financial data and stop further incompatible writes using an approved procedure.
2. Assess whether a compatible application rollback is safe with the current schema. Reverting source alone does not undo database migrations.
3. If necessary, prepare and test a reviewed corrective migration or restoration in a separate environment. Assess data loss and reconcile post-backup transactions before any restoration.
4. Obtain explicit owner approval for the production recovery action; use documented platform procedures and authorized credentials.
5. Verify sign-in, booking, POS, stock, subscriptions, payroll, role isolation and reconciliation; record incident and follow-up evidence.

## Readiness checklist
- [x] The [deployment report](DEPLOYMENT_REPORT.md) records the ledger through `…201` at `1493b42` (2026-12-02). Function-by-function parity has not been checked.
- [ ] Staging provisioned
- [ ] Backup validated and restoration rehearsed
- [ ] Rollback compatibility tested
- [ ] Recovery owner and escalation path confirmed
- [ ] Owner release approval

No backup or restoration was performed in this review.