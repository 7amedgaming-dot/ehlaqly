# Ehlaqly — Live Execution Handoff for Any AI

Last verified: **2026-12-13 04:27 Africa/Cairo (02:27 UTC)**. This file is the operational handoff; update it after each meaningful milestone and commit it with the corresponding work. Keep facts current and attach evidence. Never put credentials, connection strings, private keys, customer records, or generated secrets in this file.

## Active assignment

Continue the owner's authorized project completion and launch-readiness work in `7amedgaming-dot/ehlaqly`. Read `AGENTS.md`, `HANDOFF.md`, `docs/REMAINING_EXECUTION_PLAN.md`, `docs/MASTER_REQUIREMENTS.md`, relevant phase documents, and current GitHub issues/PRs before choosing the next task. Recheck `origin/main`, CI, Railway, Supabase migrations, and open issues because this checkpoint changes over time.

The owner authorized routine code changes, PR creation/merge after exact-head CI, Staging-first rollout, Production migrations/deployments, backup checks, and updating this handoff. Do not ask again for those routine steps. Use a new branch from current `origin/main` per `AGENTS.md`; never commit to or push to `main`. Keep work one phase/PR at a time and update this file, `HANDOFF.md`, and relevant tracker after each milestone. Preserve uncommitted user work if found.

## Current verified release state

- Canonical `main`: `9b225cece0dd9a42b48817ecc3a082e559f507cb` (PR #395, Smart Home Package D).
- Exact-head push CI run `49054148585`: **SUCCESS** for static and E2E jobs (audit, TypeScript, lint, Vitest, build, Playwright).
- Staging-only migration workflow `49054490532`: **SUCCESS**; applied merged migration `20261213005200_barber_home_timeline.sql` and verified no pending migrations.
- Fresh encrypted production backup run `49054501712`: **SUCCESS**; artifact `ehlaqly-20261213-0205`, SHA-256 digest recorded by Actions, expires 2027-01-12. A prior isolated restore drill on run `49024579829` completed successfully with the artifact decrypted and restored in an isolated local cluster. Keep the private key at its existing protected local location; never copy it into Git, Desktop clone, or logs.
- Production migration runner executed from clean, current `main`: applied only `20261213005200_barber_home_timeline.sql`. `--check` for both Production and Staging reported no pending migrations.
- Railway staging deployment `bb31a108-5bbb-497f-a869-08e63eb3eee4` and Production deployment `97b83433-6f77-4cd1-bfb2-a2fec22387c1`: **SUCCESS**, commit `9b225ce`.
- Fixed recurring Staging Railway cron failures: the Staging-only `SUPABASE_SERVICE_ROLE_KEY` had been invalid. Replaced it with the protected local credential belonging to Staging project `skqqziqnfvfwjjdbqavc`; that key successfully called the service-only `account_deletions_due` RPC (returned zero due accounts). Railway Staging redeployed as `1097a0c9-daed-4fbf-bc01-253e2e2a7078` **SUCCESS**. Filtered logs across two post-deploy schedule intervals showed no `Invalid API key`; still run a synthetic due-account lifecycle test before calling scheduled deletion fully verified. Production variables were not changed.
- Synthetic Staging Auth lifecycle check: created a new confirmed `example.invalid` test user, soft-deleted it through the same Supabase Admin API used by `retireAuthLogin`, then recreated the same email. Re-registration succeeded with a different Auth user ID. Hard-deleted both synthetic Auth users and verified zero residual synthetic profiles. This proves email-account re-registration only; it does **not** prove a real Google/Facebook/Apple OAuth identity can sign in again.
- Both environments returned HTTP 200 for `/api/health`, `/`, `/login`, and `/barber` after rollout. Railway environment health reported no current service issues.
- Production URL: `https://ehlaqly.com`; Staging URL: `https://ehlaqly-staging-staging.up.railway.app`.
- Both repository and Desktop clone should be current on main `9b225ce`; Desktop path: `C:\Users\Mohamed\Desktop\Ehlaqly-Complete-2026-12-12` (clean fast-forwarded clone). Confirm before further changes.
- Supabase Staging project ref `skqqziqnfvfwjjdbqavc`; Production `gpqklmywdycqwcrxexgv`. Local credentials are available in protected local `.env.local` files. Check project-ref metadata without printing URLs; never reveal or commit values.

## Immediate release blocker and open issues

1. **Issue #356 — P0 deleted-account isolation and safe social re-registration.** It remains open and is explicitly a launch blocker. Merged #363 covered important protections, but direct RLS/RPC lifecycle isolation, deletion retries/races, residual privileged routes, stale sessions, and genuine provider identity retirement/re-registration are not all evidenced as complete. Audit current `main` and issue comments first. Use synthetic Staging identities only; verify all test fixtures are rolled back/cleaned. Do not restore historical personal data, mass-ban/unban, or mutate real customer identities. Close only when acceptance criteria are demonstrated.
2. **Issue #368 — Subscription V2 UX.** It is intentionally blocked until the new catalog and subscription lifecycle are complete and commercial prerequisites are resolved. Keep the Subscription V2 feature gate **OFF**. Do not activate V2, change existing prices/plans/entitlements, collect payment, or infer approval of proposal values.

Only these two GitHub issues were open at last verification; query again.

## Remaining approved project work (review current requirements before implementation)

- Smart Home packages **E** (growth/insights using authorized existing data) and **F** (role/permission, mobile/desktop, RTL/LTR, theme, accessibility, privacy, performance and launch acceptance). A–D are complete and deployed; do not recreate them.
- Refactor/security leftovers in `docs/refactor.md`: live Railway proxy/IP behavior, Supabase Auth rate-limit dashboard review, CSP nonce decision, remaining `desk_boot`/batch-save measurement and final desk/provider/booking-flow validation. Some refactor parts already landed; inspect current checkboxes/evidence.
- Deleted-account/auth lifecycle P0 as above, including safe OAuth re-registration. Real-provider validation may require owner-held Google test credentials; do not ask for secrets in chat.
- Remaining Admin Dashboard requirements in `docs/ADMIN_3_MASTER_PLAN.md` and `docs/MASTER_REQUIREMENTS.md`, including R26.3 admin 2FA and any owner-dependent financial decisions.
- Google sign-in branding/auth domain (R9.5), native iOS/Android checks, real-device QA, accessibility and full launch checklist; verify status before starting.
- Subscription V2 phases remain behind OFF. Finish prerequisites and tests without activation; keep #368 deferred until its required catalog and commercial decisions are ready.

## Required workflow

1. Fetch current `origin/main`, inspect branch state, CI, open PRs/issues and relevant docs. Never overwrite user changes.
2. Pick one concrete requirement. Create a new branch from current `origin/main`; inspect the SQL/business-rule contracts before changing client behavior.
3. Add/update tests that establish the acceptance criteria. Run the project checks when appropriate; do not weaken, skip, or silently disable existing tests.
4. Open a PR with clear evidence. Merge only after all required checks pass on the exact PR head. Do not push directly to `main`.
5. If a migration is needed, deploy Staging first using the approved main-only workflow after green main CI, inspect Staging behavior, then create/check a fresh encrypted Production backup and migrate Production from clean current `main`. Never bypass migration guards or apply unmerged SQL.
6. Deploy/verify Staging and Production SHA, service health, database migration ledger, public routes, and feature-specific behavior. Roll back app code only through the documented Railway workflow; do not restore/overwrite databases without a reviewed recovery plan.
7. Update this handoff and `HANDOFF.md` plus the relevant plan/tracker with timestamps, exact SHAs/run IDs, migration names, deployment IDs, URLs/statuses and remaining blockers. Commit updates on the active work branch and push via PR.

## Safety and scope constraints

- Never write secrets, private keys, connection strings, one-time codes, customer data, or Auth records to chat, logs, commits, test output, or artifacts beyond the existing encrypted-backup workflow.
- Never modify or delete real users, their history, bookings, shops, billing, or team test accounts without explicit owner instruction. Synthetic tests must be isolated and cleaned up.
- Preserve existing approved commercial rules and live subscription behavior. V2 stays OFF.
- No paid services, runner overages, AI spend, or plan changes without approval. The approved encrypted backup and Staging migration workflow already exist.
- Distinguish owner-approved requirements from ideas or proposed values in attached prompts/docs. Do not implement proposed pricing, marketing package rates, or new payment behavior without the required decision.

## Checkpoint log

- 2026-12-13: PR #395 merged at `9b225ce`; CI `49054148585` passed. Staging migration run `49054490532` passed. Fresh backup run `49054501712` succeeded. D migration applied to Production from clean current `main`; Railway Staging/Production deployments `bb31a108` / `97b83433` succeeded. All eight route checks returned 200. Fixed Staging cron's invalid service key; redeploy `1097a0c9` succeeded, service-only RPC returned zero due accounts, and two filtered schedule intervals had no key error. Synthetic email account soft-delete/re-register created a new Auth ID; both synthetic users and profiles were removed. Issue #356 remains the P0 launch blocker because real-provider OAuth re-registration is not verified; #368 remains intentionally blocked with V2 OFF.

**Next action:** inspect current `origin/main`, #356 and `docs/refactor.md`; map the acceptance criteria to existing merged protections and current tests, then implement the smallest remaining P0 gap in a dedicated PR. Do not close #356 from documentation-only evidence.
