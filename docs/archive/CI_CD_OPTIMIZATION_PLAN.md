# CI/CD optimization plan

- [x] Read main workflow and existing rules; identified redundant runs and monitoring frequency.
- [x] Prepare PR-only cancellation, full-check-preserving opt-in isolated runner routing and hourly uptime schedule.
- [x] Document secure ephemeral VM registration, opt-in variable, rollback, cost baseline and next steps.
- [ ] Owner configures disposable VM and repository runner/variable/label. Verify first real CI job; keep branch protection and required checks.
- [ ] Merge optimization only after full green CI; reconcile and test existing PRs one at a time. Prioritize deleted-account #356.
- [ ] Verify backups/restore and deployments. Restore faster health monitoring using an approved free monitor if desired.
- [ ] Measure actual savings; complete remaining refactor, V2, admin and all product acceptance requirements. No release before verification.

No budget increases, project transfer, or production changes authorized by this optimization. Keep all product prices and V2 gate unchanged.
