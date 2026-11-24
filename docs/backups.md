# Database backups

A GitHub Action (`.github/workflows/db-backup.yml`) backs up the live database every night at 00:30 UTC:

1. `pg_dump` of the `public`, `auth` and `storage` schemas (tables, functions, data, accounts).
2. **Restore test:** the dump is restored into a throwaway Postgres 17, and the run fails if key tables
   (`shops`, `profiles`, `tickets`, `plans`, `auth.users`) come back empty.
3. Encrypted with GPG (AES-256) using a passphrase, then kept as a run artifact for **30 days**.

The dump holds every customer's personal data. It is never stored unencrypted, and never goes in git.
Photos in the `shop-photos` bucket are files, not database rows, so they are **not** in this backup.

## Where it runs
Only where the repo variable `BACKUP_ENABLED` is `true`. Adding secrets needs admin on the repo, so it runs in
the maintainer's private fork. GitHub pauses scheduled workflows after 60 days with no commits in a repo:
push `main` to the fork now and then.

## Setup (once, repo admin)
Repo → Settings → Secrets and variables → Actions:
- **Secrets:**
  - `BACKUP_DB_URL`: Supabase → Connect → Session pooler URI (port 5432), with the database password.
  - `BACKUP_PASSPHRASE`: a long random passphrase. **Keep a copy in a password manager.** Lose it and every
    backup is unreadable.
- **Variables:** `BACKUP_ENABLED` = `true`.
- Actions tab → «DB backup» → Run workflow, and check it goes green.

## Getting a backup
Actions → «DB backup» → a green run → download the artifact. Or:
```bash
gh run download <run-id> -R <owner>/ehlaqly -D backups/   # backups/ is git-ignored
gpg -d backups/<name>/<name>.dump.gpg > backups/db.dump   # asks for the passphrase (gpg ships with Git Bash)
```

## Restoring
Restore into a **new** Supabase project (or a scratch database) first; never over the live one without a plan.
```bash
pg_restore -d "<target connection string>" --no-owner --no-privileges --clean --if-exists backups/db.dump
```
Then re-run the extension setup (`pg_cron`, `pg_net`) from the migrations if the target lacks them.
Delete `backups/db.dump` when done.
