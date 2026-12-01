# Ehlaqly — Safe Security Execution Plan (2026-12-01)

Scope: read-only review of existing security controls and a safe implementation plan. This document is on `audit/security-safe-execution-20261201` only. No production database access, deployment, or merge is authorized.

## Baseline and evidence
- `docs/MASTER_REQUIREMENTS.md`: S-01 through S-06, conflicts C-00 through C-16.
- `docs/PROGRESS_TRACKER.md`: S-01/S-02/S-03 marked implemented; staging and backup/restore pending.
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
7. Document findings with severity, evidence, reproduction in test environment, and proposed remediation. Do not publish exploit details.

## Priority 1 — prepare isolated staging
- Obtain owner approval for a separate Railway staging service and separate Supabase project, isolated credentials and test-only data.
- Establish backup policy, retention, access controls and a restore drill in staging before any risky migration.
- Review branch protection, required checks, deployment gates and approvals for `main`.
- Never copy live customer data into staging without a separately approved sanitization plan.

## Priority 2 — changes, only after verification
- One issue and one branch/PR per fix. Tests first, smallest patch, then typecheck/tests/build and security review.
- SQL migrations only as new files, dry-run on staging; prepare rollback and validate historical data compatibility.
- Require explicit owner approval for merge, deployment, production secrets, migrations or live database access.

## Stop/go checklist
- [ ] CI green for the exact proposed commit
- [ ] Security tests against isolated PostgreSQL pass
- [ ] Critical and high findings addressed or explicitly accepted by owner
- [ ] Staging isolated and operational
- [ ] Backup and restore validated
- [ ] Rollback documented
- [ ] Owner approval before merge or production changes

## Current verification limitations
This initial audit reviewed selected GitHub files and documentation only. Tests were not executed, production configuration was not inspected, and no live security assessment was performed. Treat documentation claims as unverified until checked.

## GitHub PR status — 2026-12-01
- PR: https://github.com/mediazone2025-web/ehlaqly/pull/120
- Head: `audit/security-safe-execution-20261201`; base: `main`.
- Opened as **draft** for review; not merged, not deployed.
- This update is documentation-only; no code fix or live database change was made.
- The PR's current CI and mergeability must be checked in GitHub before requesting approval.

## Detailed execution queue

| Order | Task | Current status | Acceptance evidence |
|---|---|---|---|
| 0 | Preserve isolated branch and draft PR | Done | PR #120 |
| 1 | Confirm S-01/S-02/S-03 fixes against current `main` and PR #101 | Code present; verification pending | Diff and test results |
| 2 | Typecheck, unit tests, production build | Not run in this review | CI logs for exact SHA |
| 3 | OTP concurrency and replay tests against isolated Postgres | Pending | Parallel-request test report |
| 4 | Audit account recovery, alternate verification and authorization | Pending | Endpoint-by-endpoint findings |
| 5 | Audit RLS, SECURITY DEFINER, service-role exposure | Pending | Least-privilege test matrix |
| 6 | Review file upload validation, secrets and dependencies | Pending | Evidence and remediation PRs |
| 7 | Create isolated Railway/Supabase staging | Awaiting owner access/approval | Separate project and test data |
| 8 | Backup and restoration drill in staging | Pending | Successful restore record |
| 9 | Review branch protection and release gates | Pending | Required checks and approval rules |
| 10 | Approve merge or production release | **Not authorized** | Explicit owner approval |

### Release rule
Opening or updating this PR is **not** approval to merge, deploy, apply migrations, access production secrets, or modify the live Supabase database. These require separate explicit approval.

### Important distinction
`Implemented` in the repository's progress tracker means the code was reported as written. It does not mean the current audit independently executed tests or verified production security.
