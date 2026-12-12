# Subscription V2 — handoff
2026-12-12. Phase 01/12 (discovery) completed; 11 remaining. This is checklist progress (8.3%), not feature completeness; implementation and deployment are 0 verified. Branch feature/subscription-system-v2, baseline catalog reviewed in staging and production. Re-run preflight as counts can change.
## What changed
- scripts/subscription-v2-preflight.sql committed cb493f5; identical SELECT verified on both Supabase projects.
- docs/SUBSCRIPTION_V2_PLAN.md: approved targets, proposal flags, integration points and implementation gates.
- docs/SUBSCRIPTION_V2_TEST_REPORT.md: evidence and missing tests.
## Next exact step
Read AGENTS.md, root HANDOFF.md, plan.md, docs/refactor.md and this plan. Recheck main and open PRs. Complete/coordinate existing refactor gate. Then design versioned plans with preserved legacy entitlements and invoice quote snapshots; inspect current schema and db-map live functions, create migration using repo generator, test in PGlite and update generated types + fingerprint. Never update active plans directly. Use isolated staging after required checks. Do not change production prices, staff entitlements, or offers before transition approval.
## Blockers
Full checkout/local Node dependency install and tests not available in this connector-only operation; no migration generated, no application changes or rollout. Plus name and new worker limits, extra branch/add-on pricing, monthly boundary and Business queue UI conflict remain proposals/decisions, not activated. Read-only Supabase preflight did not test tenant access. Refactor remains partly open per existing HANDOFF. No secrets in files.
## Acceptance
For the next agent: commit every verified part and update this handoff and root plan; report actual tests and CI SHA; no merge of unverified code, no production activation without approval.
