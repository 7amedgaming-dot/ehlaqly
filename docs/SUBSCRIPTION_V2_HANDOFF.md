# Subscription V2 — handoff
2026-12-12. Phase 01 complete, phase 02a coded and rollback-only staging verified; 02b and phases 03–12 remain. No persistent migration, no activation, no deployed features. Branch feature/subscription-system-v2; draft PR #350. Main was one commit ahead (d7cc8d0) when compared; reconcile without overwriting refactor work before merge.
## What changed
- Phase 01: scripts/subscription-v2-preflight.sql and read-only aggregate discovery in both environments.
- Phase 02a: supabase/migrations/20261212133125_subscription_v2_catalog.sql (3e22d5d); immutable private catalog revisions, actual legacy snapshots, six inactive proposals, private grants and RLS.
- src/lib/database-types.manifest.json updated with migration blob (fae5949). Public schema types unchanged; live public regeneration verification still pending.
- src/lib/db.billing.test.ts added 3 targeted regression tests (20e3a191). Actual staging rollback transaction ran exact SQL and passed all catalog/security assertions. Separate read-back confirmed no residual schema in either environment and unchanged live plan catalog. Full CI pending.
## Next exact step
Read AGENTS.md, root HANDOFF.md and docs/SUBSCRIPTION_V2_PLAN.md. Recheck main, open PRs, and coordinate unfinished refactor. Reconcile latest main into this branch. Check full current-head CI (PGlite, typecheck, lint, build, migration order); preserve the new tests. Then phase 02b: design per-subscription effective version pins, including legacy overrides, pending invoice quotes and renewals; explicit release pointer and transaction-safe cutover. Keep existing checkout/RPC behavior until tested. Next phases follow plan.
## Blockers and decisions
Current connector session lacks complete local checkout and Node dependency install; full application tests not run locally. Draft values for Plus name, staff, extra branch 1500, annual multiplier and add-ons require commercial approval. Calendar-month vs anniversary quota basis unresolved; chair limits inherited, feature split and Business queue UI decision unresolved. Legacy catalog snapshot alone does not grandfather each existing subscription, which must be done before switching catalog. No production writes. Refactor gate remains open. Do not merge if CI fails or base is stale.
## Acceptance
Update this handoff and root plan each verified part; include current SHA, test results, and environment verification. Only activate new prices after commercial and transition approval.
