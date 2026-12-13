# Ehlaqly — Live Execution Handoff for Any AI

Last verified: **2026-12-13 06:10 Africa/Cairo (04:10 UTC)**. This file is the operational handoff; update it after each meaningful milestone and commit it with the corresponding work. Keep facts current and attach evidence. Never put credentials, connection strings, private keys, customer records, or generated secrets in this file. See [docs/MASTER_EXECUTION_TRACKER.md](docs/MASTER_EXECUTION_TRACKER.md) for the current project-wide status matrix.

## Active assignment

Continue the owner's authorized project completion and launch-readiness work in `7amedgaming-dot/ehlaqly`. Read `AGENTS.md`, `HANDOFF.md`, `docs/REMAINING_EXECUTION_PLAN.md`, `docs/MASTER_REQUIREMENTS.md`, relevant phase documents, and current GitHub issues/PRs before choosing the next task. Recheck `origin/main`, CI, Railway, Supabase migrations, and open issues because this checkpoint changes over time.

The owner authorized routine code changes, PR creation/merge after exact-head CI, Staging-first rollout, Production migrations/deployments, backup checks, and updating this handoff. Do not ask again for those routine steps. Use a new branch from current `origin/main` per `AGENTS.md`; never commit to or push to `main`. Keep work one phase/PR at a time and update this file, `HANDOFF.md`, and relevant tracker after each milestone. Preserve uncommitted user work if found.

## Current verified release state

- Canonical `main`: `60126cc7cd364e1d98adf3ba79e122d4fac9b981` (PR #405 real app hero screens and PR #406 release documentation on top of #404). PR #405 exact-head CI `49064050684` and Landing WebKit `49064050665` passed; PR #406 exact-head CI `49064126700` passed. Main CI `49064395933` and Landing WebKit `49064395834` passed for #405's application commit. Main CI `49064436700` for #406's documentation-only merge was still in progress at last observation; GitHub API then had a DNS/connectivity failure. Recheck before relying on that run.
- Exact-head push CI run `49054148585`: **SUCCESS** for static and E2E jobs (audit, TypeScript, lint, Vitest, build, Playwright).
- Staging-only migration workflow `49054490532`: **SUCCESS**; applied merged migration `20261213005200_barber_home_timeline.sql` and verified no pending migrations.
- Fresh encrypted production backup run `49054501712`: **SUCCESS**; artifact `ehlaqly-20261213-0205`, SHA-256 digest recorded by Actions, expires 2027-01-12. A prior isolated restore drill on run `49024579829` completed successfully with the artifact decrypted and restored in an isolated local cluster. Keep the private key at its existing protected local location; never copy it into Git, Desktop clone, or logs.
- Production migration runner executed from clean, current `main`: applied only `20261213005200_barber_home_timeline.sql`. `--check` for both Production and Staging reported no pending migrations.
- Latest Railway Staging deployment `a9670602-f4c7-4424-8ede-acb9b212d387` and Production deployment `d83fa94c-d976-45d5-ad38-c890d53dfc78`: **SUCCESS** on main `60126cc7cd364e1d98adf3ba79e122d4fac9b981`. Staging visual review confirms the requested backdrop is gone and device shadows remain; PR #405 now displays genuine product screen images within the devices, while distinct Android APK and browser installation actions remain under the CTAs. Staging `/`, `/app`, `/ehlaqly.apk`, `/api/health` and Production `/`, `/app`, `/ehlaqly.apk`, `/api/health`, `/login`, `/barber`, `/barbers`, `/terms`, `/privacy`, `/delete-account` returned HTTP 200. APK content type is Android package and size is 1,342,044 bytes.
- PRs #397–#406 are merged into main. #404 adds separate /app APK instructions, web-install guidance, local QR to the official app page, configured social links and root metadata/JSON-LD; #405 adds actual product screens to the hero devices. No new dependency, migration, pricing, plan, entitlement or Google Play activation. Current code release verified on main commit `030cdd5b815ef1b51c227d1b48e37805bdc71118` with CI `49064395933` and WebKit `49064395834`; same application tree plus docs is deployed as `60126cc`.
- **Staging Railway key issue and scheduled deletion flow verified:** logs showed the prior Staging service key contained a literal Unicode ellipsis, causing ByteString header errors. All three Staging Supabase variables were reset from protected Staging configuration; Production was untouched. A synthetic confirmed customer with a profile deleted through live `/api/account/delete` (HTTP 200, `{deleted:true}`) and was cleaned. A separate synthetic account with a profile and due request appeared in `account_deletions_due`, was processed by `account_delete_due`, got a deleted profile tombstone and soft-deleted Auth login; cleanup hard-deleted the synthetic user and confirmed absence. Two post-healthy schedule intervals (02:44–02:46 UTC) had no invalid-key/ByteString errors. Do not claim Google/Facebook/Apple same-provider re-registration: the owner has no dedicated social-provider test account and no OAuth login was performed.
- Stale-session check passed: after another synthetic immediate deletion, the old Staging token received HTTP 403 from Supabase Auth and repeating app deletion returned HTTP 401; the user was hard-cleaned. Same-provider OAuth still requires a dedicated owner-controlled social test account.
- Synthetic Staging Auth lifecycle check: created a new confirmed `example.invalid` test user, soft-deleted it through the same Supabase Admin API used by `retireAuthLogin`, then recreated the same email. Re-registration succeeded with a different Auth user ID. Hard-deleted both synthetic Auth users and verified zero residual synthetic profiles. This proves email-account re-registration only; it does **not** prove a real Google/Facebook/Apple OAuth identity can sign in again.
- Both environments returned HTTP 200 for `/api/health`, `/`, `/login`, and `/barber` after rollout. Railway environment health reported no current service issues.
- Production URL: `https://ehlaqly.com`; Staging URL: `https://ehlaqly-staging-staging.up.railway.app`.
- Desktop clone path: `C:\Users\Mohamed\Desktop\احلقلي\Ehlaqly-Complete-2026-12-12`; fast-forwarded to `60126cc` from the current workspace's local Git objects when GitHub DNS failed. The five latest release-handoff files were copied there; the Desktop clone is now on `main` `60126cc` with those five docs modified locally. The updated checkpoint is committed locally on branch `docs/record-final-hero-rollout-20261213`; push was blocked by DNS resolution for github.com at 04:10 UTC. Once network returns, verify the latest GitHub main/head, push the commit, create PR, wait for exact-head checks, merge, then sync Desktop clone to clean latest main.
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

## Latest landing visual correction

- Owner requested removing the pale rounded panel behind the phone/laptop mockup so the devices blend into the rest of the page.
- Staging review found the panel is `.signature-hero-product`. PR #403 is merged as `567eaa93af4203107c5d3cb35e2e87fe11ed00ca`; it changes only this CSS wrapper to transparent with no border or radius, preserving devices and shadows.
- PR #403 (`fix/landing-hero-blend-20261213`) head `4cd1ce81d97086916384cf9e7da5a29f8f54c1c3`; PR CI `49061240387` and main push CI `49061635416` passed. It merged as `567eaa93af4203107c5d3cb35e2e87fe11ed00ca`. Staging `6ca5f53a` and Production `c9f1bcc6` are SUCCESS on that same SHA; Staging visual review and Production route smoke checks passed.
- Plan prices load lazily when their section approaches the viewport. “Loading active plans” in the initial top-of-page accessibility tree alone does not establish a failed request; scroll to the plans section before diagnosing.

## Checkpoint log

- 2026-12-13: PR #395 release completed on `9b225ce`; exact-main CI `49054148585`, Staging migration `49054490532`, encrypted Production backup `49054501712`, and restore drill `49024579829` succeeded. PR #397 merged as `c34f78d`; PRs #398/#399 fix landing-hero overlap and add device depth, with CI/WebKit green. Staging `1b532b77` and Production `192ae222` now run `c0798ae`; health/home/login/barber returned 200 in both. Live Staging browser review showed one customer state and no overlapping panels. Repaired Staging Supabase variables after finding a literal ellipsis in the prior service key. Immediate deletion, due-account deletion and stale-token rejection passed synthetic Staging checks, with hard cleanup confirmed; two post-healthy minute intervals (02:44–02:46 UTC) show no invalid-key/ByteString errors. Issue #356 remains open because social-provider re-registration was not tested; #368 remains intentionally blocked with V2 OFF.

**Next action:** inspect current `origin/main`, #356 and `docs/refactor.md`; map acceptance criteria to merged protections/current tests, then implement one small remaining P0/P1 gap in a dedicated PR. Re-audit Smart Home E/F and Admin 3.0 alongside current issue/PR inventory. Do not close #356 from documentation-only evidence. Full project launch readiness is **not certified** while #356 and the remaining E/F, admin, native-device and accessibility work are open. Keep #368 deferred and Subscription V2 OFF.
