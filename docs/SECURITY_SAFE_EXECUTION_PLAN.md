# Ehlaqly — Safe Security Execution Plan (2026-12-01)

> **Staging is the very last item of every plan** (owner's decision, 2026-12-02): a staging environment, backups with a tested restore, and the rollback plan come after all the other work, right before launch. The ordinary development workflow is documented in `AGENTS.md`.
> **Scope of this 2026-12-02 review:** documentation on a separate branch for review only. This review authorizes no merge, deployment, migration or production database changes.

Scope: read-only review of existing security controls and a safe implementation plan. Originally created on `audit/security-safe-execution-20261201`; now also present on `main`. No production database access, deployment, or merge is authorized.

## Baseline and evidence
- `docs/MASTER_REQUIREMENTS.md`: S-01 through S-06, conflicts C-00 through C-16.
- `docs/PROGRESS_TRACKER.md`: S-01 through S-04 marked implemented; staging and backup/restore pending.
- `src/lib/server/otp.ts`: compare-and-set for OTP attempt count; shared per-phone limit; daily attempts budget.
- `src/lib/server/otp-check.test.ts`: mocked concurrency tests, not a live PostgreSQL concurrency test.
- `src/app/api/password/reset/route.ts` and `src/app/api/phone/link/route.ts`: IP rate limit plus OTP checks.
- `.github/workflows/ci.yml`: PR checks for typecheck, Vitest, Next build; no deploy in this workflow.
- `AGENTS.md`: feature freeze and merge/deployment constraints.

## Priority 0 — verify without touching production
1. Verify the status of the OTP security PR and the exact branch/commit containing fixes.
2. Run `npm ci`, `npx tsc --noEmit -p .`, `npx vitest run`, `npx next build` in an isolated checkout. Do not use production secrets.
3. Add isolated PostgreSQL concurrency tests for OTP check attempts and daily budget; prove parallel requests cannot bypass limits.
4. Review every authentication and account-recovery route, including alternative verification flows, for consistent rate limits, replay resistance and account enumeration.
5. Audit authorization across Supabase RLS, SECURITY DEFINER functions, grants, and service-role API routes with least-privilege tests.
6. Check upload validation by file signatures, size limits and access policy; check secrets exposure and dependency advisories.
7. Document findings with severity, defensive evidence, and proposed remediation.

## Priority 1 — changes, only after verification
- One issue and one branch/PR per fix. Tests first, smallest patch, then typecheck/tests/build and security review.
- SQL migrations only as new files, with DB tests (PGlite); prepare rollback and validate historical data compatibility. (A dry run on staging comes once staging exists: the last item.)
- Require explicit owner approval for merge, deployment, production secrets, migrations or live database access.

## Last — isolated staging and backups (after everything else)
- Obtain owner approval for a separate Railway staging service and separate Supabase project, isolated credentials and test-only data.
- Establish backup policy, retention, access controls and a restore drill in staging before any risky migration.
- Review branch protection, required checks, deployment gates and approvals for `main`.
- Never copy live customer data into staging without a separately approved sanitization plan.

## Stop/go checklist
- [ ] CI green for the exact proposed commit
- [ ] Security tests against isolated PostgreSQL pass
- [ ] Critical and high findings addressed or explicitly accepted by owner
- [ ] Rollback documented
- [ ] Owner approval before merge or production changes
- [ ] Last: staging isolated and operational
- [ ] Last: backup and restore validated

## Current verification limitations
This initial audit reviewed selected GitHub files and documentation only. Tests were not executed, production configuration was not inspected, and no live security assessment was performed. Treat documentation claims as unverified until checked.

## GitHub PR status — 2026-12-02

[#120](https://github.com/mediazone2025-web/ehlaqly/pull/120) merged into `main` on 2026-12-01 at `c1c77c8`. Its [CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46745964791) passed. GitHub confirmed #101, #102, #106 and #131 are merged. The initial open PR list was empty. #140 and its dependent #143 opened during the review.

## Detailed execution queue

| Order | Task | Current status | Acceptance evidence |
|---|---|---|---|
| 0 | Preserve isolated branch and draft PR | Done | PR #120 |
| 1 | Confirm S-01/S-02/S-03 fixes against current `main` and PR #101 | PRs #101 and #106 merged; targeted independent review pending | Merged code and mocked OTP tests |
| 2 | Typecheck, unit tests, production build | GitHub Actions passed at `4264358` | [CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46796223851); isolated local rerun was outside this review |
| 3 | OTP concurrency and replay tests against isolated Postgres | Pending | Parallel-request test report |
| 4 | Audit account recovery, alternate verification and authorization | Pending | Endpoint-by-endpoint findings |
| 5 | Audit RLS, SECURITY DEFINER, service-role exposure | Pending | Least-privilege test matrix |
| 6 | Review file upload validation, secrets and dependencies | Pending | Evidence and remediation PRs |
| 7 | Review branch protection and release gates | GitHub API returned 403 for branch protection and rulesets | Confirm required checks and approval rules with repository settings |
| 8 | Approve merge or production release | Owner merges to `main` directly (2026-12-02) | Owner's instruction |
| 9 | **Last:** create isolated Railway/Supabase staging | After everything else; needs the owner's accounts | Separate project and test data |
| 10 | **Last:** backup and restoration drill in staging | After staging | Successful restore record |

### Release rule
Opening or updating this PR is **not** approval to merge, deploy, apply migrations, access production secrets, or modify the live Supabase database. These require separate explicit approval.

### Important distinction
`Implemented` in the repository's progress tracker means the code was reported as written. It does not mean the current audit independently executed tests or verified production security.

## Reconciliation 2026-12-02 (`093e94c`)

- The [security audit](SECURITY_AUDIT.md) from #131 covers migrations through `…135`. Later staff, financial and inventory RPCs still need an authorization and tenant-isolation review.
- #138's isolated tests cover selected staff, owner, outside-shop and anonymous permissions for stock functions. The [permissions matrix](PERMISSIONS_MATRIX.md) records the current coverage. Independent PostgreSQL concurrency and signed-in UI remain pending.
- S-06 remains open on `main`. [#140](https://github.com/mediazone2025-web/ehlaqly/pull/140) proposes named platform roles, admin MFA and a protected audit log (R26.2–R26.4). Its [original PR CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46797097499) passed with 419 tests. Custom roles, owner enrollment/activation and authenticated browser verification remain pending. The proposal uses migration timestamp `20261212000202`, already used on `main` by catalog variants. Assign a unique timestamp after #142's merged `…210` on #140 and rerun the integrated checks before release. The [rollback plan](ROLLBACK_PLAN.md) is available as a readiness draft. Staging, backup and a successful restore drill remain release gates.
- [#143](https://github.com/mediazone2025-web/ehlaqly/pull/143) relies on #140 for authorization and audit logging. Its [CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46797598720) failed on the duplicate migration timestamp. After resolving migration order, verify access control for maintenance switches and signed-in behavior in an isolated environment.
- GitHub and the [deployment report](DEPLOYMENT_REPORT.md) were reviewed as evidence. Production PostgreSQL, auth flows and environment settings were outside the review.
