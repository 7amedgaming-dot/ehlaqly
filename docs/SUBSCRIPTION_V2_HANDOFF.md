# Subscription V2 — handoff
2026-12-12. Phase 01 complete; 02a and 02b-1 implemented and staging rollback-only assertions passed; 02b-2 and phases 03–12 remain. Draft PR #350 on feature/subscription-system-v2. No persistent migration, activation or deployed feature.
## What changed
- Phase 01: scripts/subscription-v2-preflight.sql; aggregate discovery.
- 02a: private catalog migration 20261212133125_subscription_v2_catalog.sql, six inactive draft records and legacy catalog snapshots, protected by grants/RLS/immutable revisions.
- Reconciled main d7cc8d0 (#349) into feature branch as 77760b6, preserving refactor updates. At latest comparison branch was zero commits behind main.
- 02b-1: private migration 20261212133741_subscription_v2_legacy_candidates.sql; candidate capture of shop-specific effective terms and first-observed pending quotes, drift report, disabled gate. Explicitly not an active pin. Added reproducible checks in scripts/subscription-v2-legacy-checks.sql. Both committed migrations executed inside rollback-only staging transaction; passed final assertions after correcting an intermediate syntax error. Verified no residual schema and unchanged live catalog in both environments.
- Manifest fingerprint updated; 2 additional PGlite regression tests (048ed990). CI 48980980900 failed at TypeScript TS2345; fixed the catalog query row type in 6ea8b7b. Full CI must be rerun on final head; no verified full CI pass. Public generated types unaffected by private schema only; verify actual regeneration after staging application.
## Next exact step
Recheck main and #350, reconcile concurrent changes, inspect full CI for final head; fix failures without bypassing tests. Phase 02b-2: implement effective per-subscription version pin and read/checkout/renewal integration plus atomic final capture and reconciliation of legacy pending invoice terms; do not re-price existing pending orders or remove overrides. Audit all live RPC overloads and preserve current behavior behind OFF gate. Proceed to quota and branches only after regression tests. No commercial activation without approval and staging rollout gate.
## Blockers and decisions
Full app tests not verified. Refactor gate still open. Plus name, staff limits, add-on/extra branch prices, annual terms and cycle boundary are proposals. Existing candidates do not yet protect entitlements at runtime; final atomic cutover required. No production writes. Do not merge failing or stale code, and do not enable new prices before approval.
## Acceptance
Update handoff and root plan after every verified part; include commit and CI evidence, actual deployment/rollback status, next exact step.
