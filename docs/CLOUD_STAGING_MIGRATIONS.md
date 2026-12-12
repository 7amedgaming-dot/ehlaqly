# Cloud staging migrations — fallback when local checkout is unavailable

Use GitHub Actions on the existing repository instead of a local terminal. This workflow is staging only: it calls the unchanged `scripts/db-migrate.cjs`, verifies the exact latest main SHA and successful push CI, rejects other Supabase projects and transaction-pooler port 6543, and never runs on a PR. It creates no hosting service and does not enable additional spending.

## One-time setup (repository owner)

1. In the **ehlaqly-staging** Supabase project (ref `skqqziqnfvfwjjdbqavc`), open Connect and choose the Session pooler connection string, port 5432. Use the existing authorized database password. Never use the production URL.
2. GitHub repo → Settings → Secrets and variables → Actions → New repository secret. Name it `STAGING_DATABASE_URL`; paste the staging connection string there, never into chat or code. No secret value is needed by the coding agent.
3. After this PR merges and main's CI is green, open Actions → **Staging database migrations** → Run workflow → branch main → mode check. Confirm expected pending files only.
4. Run the same workflow with mode apply. It runs the normal migration runner and checks zero pending files. Do not run the desktop migration script concurrently.
5. Verify live staging migration ledger, policy guards, V2 gate OFF, and then activate Railway's staged source switch. Verify the deployed SHA, health and authenticated flows; #356 needs actual synthetic social re-registration evidence.

Only use existing Actions allowance; do not enable paid overage. This workflow does not access production, take a backup, restore, or deploy. Production rollout still requires a fresh encrypted backup, isolated restore verification, approved migration runner and staging acceptance. If the secret is missing, the run fails safely. If main changes before the run begins, rerun on current green main. No persistent change has been made by adding this workflow.
