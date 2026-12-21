# Refactor checkpoint — 2026-12-12

## Current verified state

2026-12-12 night — **Refactor closed.** All ten parts are done on main except two items that are not code: Supabase Auth rate limits (part 6) need someone with access to project gpqklmywdycqwcrxexgv to review them in the dashboard (this account gets «You do not have access»), and the nonce CSP (part 6) is deferred on purpose: Next.js puts a nonce only on per-request pages, so every static page would turn dynamic (slower, costlier); the current CSP keeps frame-ancestors, base-uri, object-src and form-action closed. Revisit if the site ever shows user-written HTML. Last PRs: #377 desk_boot + batch service saves (migration 20261212201337, applied to production), #378 desk shop tab and account menu, #379 team / expenses hooks, #380 e2e as its own CI job (CI ~5 → ~3 min, required check still named check), #381 services and booking data out of Catalog / LiveShop, #383 call() results from the schema + CI test that database.types.ts matches the migrations. Production on Railway runs main 9b27fb5 (#369, includes all of the above), /api/health 200; the Railway GitHub link works again. Nothing left to continue here; the steps below are history.

2026-12-12 — PR 7 integration candidate: reconciled original single-commit lint/type-safety delta from e082cd4 against current main 891370f using exact original blob identity for unchanged base files and contextual edits for changed files. Kept new OTP/mail/db-down code and existing pgHint/offline sale semantics; added two error classification regression tests. No migration or production change. Merge commit retains both parent histories. Knip cleanup, fresh CI and all required tests are still pending; do not mark part 7 done or merge until verified. Part 6 follow-up IP/Auth/CSP/advisor review remains open; do not repeat applied SQL.

2026-12-12 — Part 6 database rollout: Supabase connected. Applied the two already-merged auth migrations to production in order (20261212013344_alias_signup_server_only.sql, 20261212104103_restore_alias_signup_trigger.sql); staging repair had already been applied. Before production: Railway SUCCESS c529bb6 in both environments, compatible server registration route checked, encrypted backup artifact ehlaqly-20261211-1531 present and unexpired (run 48814366815; latest artifact checked, prior restore drill documented). Staging rollback-only SQL regression passed: alias with forged user_metadata denied (42501), alias with server app_metadata accepted, ordinary email accepted; zero residual synthetic users. Production read-only catalog check: 209/209 repository migration filenames present, no missing/extra, exactly one enabled deferred block_alias_signup trigger bound to auth_block_alias_signup(), server mark present, anon/authenticated EXECUTE denied. Staging: all 209 repo files present plus one historical unmatched ledger entry 20261212000357_booking_reminders_chat_arrival.sql; no missing files, trigger and grants verified. Do not delete that historical entry without reconciliation. Security advisors returned warnings (staging 5, production 31) and info (one each); none in returned results named this function; separate review remains. No production signup or customer data tests performed. Part 6 SQL gate verified, but live proxy/IP behavior, Auth dashboard limits and nonce CSP decision remain; do not mark entire part 6 verified. Part 7 #341 remains open and unmergeable on previous head; reconcile with main and rerun CI.

## Exact continuation

1. Read AGENTS.md, main HANDOFF.md and this checkpoint on chore/lint-types. Check latest branch heads and open PRs. Do not repeat part 6 migrations. Main inspected: 891370f183385bbef2d200e0eec02cc298a372fe; app deployed: c529bb649b3bb58db703e42724ffcd82777f4cb4. PR #339 and #342 merged. CI on main 48966992572 passed; latest part 7 CI must be checked again.
2. Verify live proxy IP header handling and Supabase Auth rate limits, review security advisors separately, and get owner decision on nonce CSP before enabling it. Reconcile the staging-only historical migration entry against original SQL/history without deleting entries or altering applied files.
3. Resolve #341 with a non-rewriting merge of origin/main into chore/lint-types; preserve newer auth, offline sales and push fixes, inspect actual conflicts. Review Knip results, run lint, tsc, Vitest, build, migration-order and Playwright; verify CI for new SHA before squash merge. No direct pushes to main. No untested merge.
4. Complete parts 8, 9 and 10 in order with separate PRs. Update every affected plan and HANDOFF at each verified milestone or blocker, commit and push branch checkpoints, no secrets or real customer data. Keep part 6 remaining checks distinct from SQL rollout. Admin 3.0 remains behind refactor gate.

## Evidence links

- [Part 6 PR #339](https://github.com/mediazone2025-web/ehlaqly/pull/339)
- [Repair PR #342](https://github.com/mediazone2025-web/ehlaqly/pull/342)
- [Part 7 PR #341](https://github.com/mediazone2025-web/ehlaqly/pull/341)
- [Main CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/48966992572)
- [Backup run](https://github.com/mediazone2025-web/ehlaqly/actions/runs/48814366815)
- Railway staging deployment 2a411a8c-cfae-467c-92ef-b32c07671ff7; production c4a0ea1d-25f0-4ec2-8ae1-3b0aeee86157.

## Previous checkpoint (historical, superseded)

# Refactor checkpoint — 2026-12-12

Status: **read-only review completed; database verification blocked; no application code or database changes made in this checkpoint.**

## Evidence refreshed from GitHub and Railway

- Main inspected: [891370f](https://github.com/mediazone2025-web/ehlaqly/commit/891370f183385bbef2d200e0eec02cc298a372fe), documentation-only PR [#343](https://github.com/mediazone2025-web/ehlaqly/pull/343), [CI successful](https://github.com/mediazone2025-web/ehlaqly/actions/runs/48966992572) on that SHA (type-check, Vitest, build, isolated browser tests).
- Part 6 corrective migration [#342](https://github.com/mediazone2025-web/ehlaqly/pull/342) is already merged as `c529bb649b3bb58db703e42724ffcd82777f4cb4`. Do not recreate it. `supabase/migrations/20261212104103_restore_alias_signup_trigger.sql` creates the missing constraint trigger only when absent.
- Railway returned SUCCESS for the compatible commit `c529bb6` in staging (deployment `2a411a8c-cfae-467c-92ef-b32c07671ff7`) and production (deployment `c4a0ea1d-25f0-4ec2-8ae1-3b0aeee86157`). The later docs-only SHA was SKIPPED in both. This proves app deployment status, not the SQL ledger or trigger.
- Confirmed a successful historical [nightly backup run](https://github.com/mediazone2025-web/ehlaqly/actions/runs/48814366815), 2026-12-11. Verify the latest usable encrypted backup and restore evidence before production writes.
- Part 7 [#341](https://github.com/mediazone2025-web/ehlaqly/pull/341), branch `chore/lint-types`, inspected code head `e082cd4f7f52f4216e4c45eb923740deaa228119`: open, not mergeable. Previous [CI](https://github.com/mediazone2025-web/ehlaqly/actions/runs/48915005097) passed on that older head; not sufficient for a resolved merge. Branch comparison against inspected main: 8 commits ahead / 8 behind, 42 overlapping paths (not necessarily 42 conflicts). The branch was stacked on earlier work already squash-merged; do not overwrite newer auth, database, offline or push fixes.
- [#340](https://github.com/mediazone2025-web/ehlaqly/pull/340) remains a separate draft account UI PR. Do not modify it during this refactor.
- Refactor status remains 6/10 merged; 5/10 verified in production according to the prior refactor register. Parts 8–10 are pending. No new completion credited.

## Exact next action — part 6 (P0)

Direct Supabase access is not available in this session. Connect an authorized Supabase integration or use the existing approved development environment. Never paste credentials into chat or commit them. Do not run a production migration until staging is verified. Run the following read-only catalog checks in each identified database, starting with staging; do not use customer data.

```sql
BEGIN READ ONLY;
SELECT to_regclass('public._migrations') AS migration_ledger;
-- Only run the following ledger query if the result above is non-null.
SELECT name, applied_at FROM public._migrations
WHERE name LIKE '20261210000100_%'
   OR name LIKE '20261212013344_%'
   OR name LIKE '20261212104103_%'
ORDER BY name;
SELECT t.tgname, t.tgenabled, t.tgdeferrable, t.tginitdeferred,
       pg_get_triggerdef(t.oid) AS definition,
       p.oid::regprocedure AS function_name
FROM pg_trigger t
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE t.tgrelid = 'auth.users'::regclass
  AND t.tgname = 'block_alias_signup';
COMMIT;
```

Acceptance: the ledger includes the correct files, the expected trigger exists once, is enabled for normal application writes, deferred and bound to `public.auth_block_alias_signup()`, and isolated regression tests prove the intended authorized and unauthorized paths. Catalog existence alone is not proof of behavior.

If the corrective migration is pending in staging: from a clean up-to-date main checkout use the project migration script, review its pending set first, confirm no unrelated pending migrations would be applied, then apply only through the approved workflow. Commands (read check before execution):
```bash
git fetch origin
git switch main
git pull --ff-only
node scripts/db-migrate.cjs --check --staging
# After checking target and approved pending set:
node scripts/db-migrate.cjs --staging
node scripts/db-migrate.cjs --check --staging
```
Re-run the catalog checks and staging behavior checks. Only after successful staging, a verified compatible production deploy, current backup and appropriate authorization, repeat the ledger/catalog check in production, and if necessary apply via the production migration workflow from main. Do not run destructive tests on production. Record actual output (redacted), date, migration ledger evidence and deployment IDs. If checks fail, stop and follow AGENTS.md escalation. Review live proxy IP behavior, Supabase Auth rate limits and the pending nonce CSP decision separately; do not silently enable a costlier CSP mode.

## Then resume part 7

Read the latest main, AGENTS.md, HANDOFF.md, and main's docs/REFACTOR_HANDOFF.md. Reconcile #341 with latest main by merging origin/main into the work branch (no rebase/force-push). Preserve all already-merged fixes, resolve actual conflicts with three-way comparison, review Knip findings and run lint, tsc, Vitest, build, migration order and Playwright. Verify green CI on the updated head. Update docs/refactor.md, HANDOFF.md, docs/REFACTOR_HANDOFF.md and progress registers with real evidence. Merge only when gates are met. Then parts 8, 9 and 10 in order. Do not start Admin 3.0 while the refactor gate is open.

## Handoff prompt

Continue from this checkpoint, not from the beginning. Re-read current GitHub and Railway state and confirm Supabase access. Start at part 6 catalog/ledger verification, then reconcile #341. Update the current work branch's handoff and progress records after every confirmed milestone or blocker, push checkpoints, and never count an unverified migration or untested change as complete. No secrets, no direct pushes to main, no unrelated feature or price changes.

