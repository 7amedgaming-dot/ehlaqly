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
