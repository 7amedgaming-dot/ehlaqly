# Rollback plan — readiness draft
Baseline: `9ae21de`, 2026-12-02. Not an executed recovery drill. Repository documents say Railway deploys each push to main and staging is deferred; obtain owner authorization and verify actual configuration before any release or recovery. No production database operations are authorized by this document.

## Before release
- Record current application commit, deployment identifier and migration ledger through authorized read-only checks.
- Identify schema compatibility between old and new app versions, migration dependencies, and operations with irreversible data effects.
- Ensure a usable encrypted backup, restricted access, recovery point and recovery time objectives agreed with the owner; confirm restoration in an isolated environment.
- Verify TypeScript, Vitest, build, migration ordering, security and money tests on isolated data.
- Document forward-fix or explicit reversible migration for each change; do not modify already-applied migrations.

## Stop conditions
Failed critical checks, migration mismatch, unauthorized data exposure, negative stock, duplicated invoice/commission, or material financial reconciliation failures. Halt additional releases and involve the owner.

## Recovery sequence (requires separate authorization)
1. Capture failure evidence and timestamps; protect customer/financial data and stop further incompatible writes using an approved procedure.
2. Assess whether a compatible application rollback is safe with the current schema. Reverting source alone does not undo database migrations.
3. If necessary, prepare and test a reviewed corrective migration or restoration in a separate environment. Assess data loss and reconcile post-backup transactions before any restoration.
4. Obtain explicit owner approval for the production recovery action; use documented platform procedures and authorized credentials.
5. Verify sign-in, booking, POS, stock, subscriptions, payroll, role isolation and reconciliation; record incident and follow-up evidence.

## Readiness checklist
- [x] All 103 repository migration filenames at 9ae21de present in the production ledger (2026-12-02). This did not compare every live function body.
- [x] Staging provisioned: Supabase project `ehlaqly-staging` (Free, eu-west-1), 2026-12-08. Its URL is `STAGING_DATABASE_URL` in `.env.local`; it holds a restored copy of production data and has no cron jobs, so it sends nothing. The staging site is https://ehlaqly-staging-staging.up.railway.app (Railway environment `staging`, service `ehlaqly-staging`), with no message, e-mail or push keys.
- [x] Backup validated and restoration rehearsed: 2026-12-08, see «Restore drill» below.
- [x] Rollback compatibility reviewed (2026-12-10, below; not executed)
- [ ] Recovery owner and escalation path confirmed
- [ ] Owner release approval

2026-12-04: the production Supabase project is on Free, and its dashboard reports that scheduled backups are unavailable. No backup or restoration was performed during verification. The isolated restore exercise remains open.
## Nightly backup (free, from 2026-12-08)

The owner chose a free backup until the first paying shop moves the project to Supabase Pro (daily
backups, 7 days). `.github/workflows/backup.yml` runs every night at 02:30 Cairo (and on demand from
Actions → «Nightly backup» → Run workflow):

- `pg_dump` 17 of the `public`, `auth` and `storage` schemas (custom format), refused if it holds fewer
  than 50 public tables.
- Encrypted with `openssl cms` (AES-256) to the certificate `scripts/backup-cert.pem`. The plain dump is
  shredded on the runner; only the encrypted file and its SHA-256 are kept, as a workflow artifact for 30 days.
- The dump holds only the list of the `shop-photos` files. The files themselves are a second artifact of the same run,
  `<name>-photos` (from 2026-12-24, encrypted the same way): the run goes red if a photo is missing or its size differs.
  Other buckets are not copied; the run warns when one holds files (`booking-chat` is empty today).
  To put them back: decrypt as in step 2 below, `tar -xf`, then upload each file to the same path in `shop-photos`
  (Storage API with the service key and `x-upsert: true`). Uploading them back has not been rehearsed.
- Setup, once: repository secret `BACKUP_DATABASE_URL` = the Supabase **session** pooler URL (Supabase →
  Connect → Session pooler, port 5432).
- **Key changed on 2026-12-24.** The first private key (2026-12-08) could not be found on the computer, so backups made
  before the change cannot be opened unless it turns up. The certificate now in the repository has the SHA-256
  fingerprint `6D:C3:B2:13 … 54:07:D6`.
- **The private key** was made on 2026-12-24 at `D:\ehlaqly-backup-key\backup-private-key.pem`, outside the
  repository. Without it no backup can be opened. Keep two copies off this computer (USB and a private
  cloud folder), never in GitHub. If it is lost, make a new pair and replace `scripts/backup-cert.pem`;
  older backups stay unreadable.

First run 2026-12-08 (run 47975692214): 115 public tables, 1.6 MB encrypted; downloaded, checksum OK,
decrypted with the private key to a valid `PGDMP` file. Not yet restored (waits for staging).

### Restore drill, 2026-12-24 (isolated local database)

Backup `ehlaqly-20261224-0026` (run 51472883069), the first one made with the new certificate, restored into an
empty PostgreSQL 17.12 on the owner's computer (`127.0.0.1` only, no `pg_net` or `pg_cron`, so nothing could be
sent). Neither staging nor production was written to. Checksum OK, opened with the new private key, restored in
8 seconds.

- Same as production, nothing missing or different: 211 tables, 1014 functions (body and security mode), run
  rights on 986 functions, read and update rights on 1440 columns, row security, 39 policies, 186 triggers, 1197
  constraints, 585 indexes.
- Row counts of 201 tables (`public`, `auth`, `subscription_v2`): equal except `otp_codes` (171 / 170) and
  `rate_hits` (2618 / 2602), which grew after the backup. Counts were compared, not the content of each row.
- Used as each role: a visitor reads the plans and is refused `profiles`, `shops.invite_code` and
  `admin_activity`; a signed-in person sees only their own profile.
- Only error: «schema "public" already exists», expected.
- Not covered: the app was not run on the restored database, and that backup had no photo files (added the same day, run 51473895983: 200 of 200, sizes checked).

To repeat it on a plain PostgreSQL 17: create the Supabase roles (`anon`, `authenticated`, `service_role`,
`authenticator`, `supabase_admin`, `supabase_auth_admin`, `supabase_storage_admin`, `dashboard_user` and the other
`supabase_*` names), a database with the schema `extensions` holding `pgcrypto` and `uuid-ossp`, then one
`pg_restore --no-owner` of the whole file. The grants come back with it. Delete the decrypted file afterwards.

### Restore drill, 2026-12-08

Backup `ehlaqly-20261208-0303` (run 47975692214) → `ehlaqly-staging`, from this computer with the official
PostgreSQL 17.12 client (`D:\tools\pgsql\bin`). Download, checksum, decrypt and restore took about 4 minutes
(restore 159 s). Result: 115 / 115 public tables, 687 / 687 public functions, 44 / 44 accounts, 32 identities;
every table's row count equals production except four logs that grew after 03:03 (`audit_log`,
`platform_audit_log`, `push_subs`, `rate_hits`). The only errors were the expected ones in step 3 and the
auth order, now fixed in the steps. The decrypted file was deleted afterwards.

**Found the same day while testing on staging:** the backup was made with `--no-privileges`, so the
restore had none of production's grants and Supabase's defaults applied instead: `anon` could run all 687
functions (production: 183), internal ones included, and `service_role` could not delete. Fixed on staging
by revoking everything and applying the 947 grant entries of a schema-only dump of production (read-only),
in one transaction. Afterwards table, column and function grants equal production's exactly
(816 / 284 / 1326; `anon` runs 183). The nightly backup now keeps grants and refuses a dump without them,
and the restore steps below put them back.

### Tests on staging, 2026-12-08

`scripts/seed-dev.cjs --remove` then a fresh seed, both pointed at staging (rehearses the R28.2 clean-up):
35 / 35 checks pass. Extra barber and admin checks, all as the real accounts through the API: plan
switches «start» / «chain» / «pro» (and «system» refused on the free trial, as the rule says); booking,
accept, queue state, close; a street receipt, a POS quick sale and the day report; customers and other
shops cannot read a shop's receipts; the admin confirms a plan payment and the plan turns active; «start»
refuses a second linked worker (`plan_limit`) but allows unlinked chairs; browser roles cannot read
`shops.invite_code`, `chairs.profile_id`, admin lists or internal functions. Staging also got migration
330 (`admin_purge_shop`) to match `main`. The screens themselves were not clicked through on staging.

### Restore drill every night, from 2026-12-24

After the backup is uploaded, the job restores the same dump into a throwaway Supabase Postgres on the runner
(`scripts/restore-drill.sh`) and deletes it. The run turns red if a table holds other rows than the dump, if
the schema or a grant differs, if a new function would be open to visitors, or if a visitor cannot search.
Manual runs skip it unless «drill» is ticked. The container has no network, and the public log shows no data.

First full pass: run 51472085184 (2026-12-24): 211 tables, 2,207 grants. Before that the drill found that the
steps below lost `subscription_v2` (the plans of the shops), the trigger on `auth.users` and the
closed-by-default rule for new functions; they are corrected.

It does not prove two things. That the private key opens the encrypted file: checked by hand on 2026-12-24 with
the new key and backup `ehlaqly-20261224-0026` (checksum OK, opens to a valid `PGDMP` file); repeat it after any
key change. And the restore into a real Supabase project, whose own `auth` and `storage` tables are already
there (last done 2026-12-08).

### Restore (into staging first, never straight into production)

1. Actions → the run → download the artifact, unzip it, check `sha256sum -c ehlaqly-*.sha256`.
2. Decrypt: `openssl cms -decrypt -binary -inform DER -in ehlaqly-….dump.cms -inkey backup-private-key.pem -out ehlaqly.dump`
3. Into an empty Supabase project (staging), with PostgreSQL 17 client tools (`pg_restore`, `psql`), from a checkout of `main`:
   ```
   psql "$STAGING" -c "create extension if not exists pg_net; create extension if not exists pg_cron; create schema if not exists subscription_v2;"
   pg_restore -d "$STAGING" --data-only --schema=auth -t users --no-owner ehlaqly.dump
   pg_restore -d "$STAGING" --data-only --schema=auth --no-owner ehlaqly.dump   # rest of auth; «users» duplicates are expected
   pg_restore -d "$STAGING" --schema=public --schema=subscription_v2 --no-owner --no-privileges ehlaqly.dump
   pg_restore -d "$STAGING" --data-only --schema=storage --no-owner ehlaqly.dump
   # our trigger on auth.users (it refuses made-up phone sign-ups)
   pg_restore -l ehlaqly.dump | grep -E ' TRIGGER auth ' > triggers.list
   pg_restore -d "$STAGING" --no-owner -L triggers.list ehlaqly.dump
   # grants: Supabase gives every object, now and later, to anon / authenticated / service_role; take that
   # away, then put back exactly what the backup had
   psql "$STAGING" -v ON_ERROR_STOP=1 -f scripts/restore-grants.sql
   pg_restore -l ehlaqly.dump | grep -E ' (DEFAULT ACL public .* postgres$|ACL (public|subscription_v2|- SCHEMA (public|subscription_v2)) )' > acl.list
   pg_restore -d "$STAGING" --no-owner -L acl.list ehlaqly.dump
   ```
   **Never skip the grants step.** Without it anyone with the public key can run every function, internal
   ones included, and the service key cannot delete rows. Backups made before 2026-12-09 hold no grants
   (`--no-privileges`): for those, take the grant entries from a `pg_dump --schema-only --schema=public`
   of a database at the same migration, as in the drill.
   `auth.users` goes first: otherwise `identities`, `sessions`, `refresh_tokens` and `mfa_amr_claims` fail
   their foreign keys. «permission denied» on `auth.schema_migrations`, `storage.migrations`,
   `storage.vector_indexes` and `storage.buckets_vectors` is expected (Supabase's own tables).

   **Not in the backup, to be put back by hand when the copy replaces production** (leave them out on
   staging, so it sends nothing):
   - the 11 scheduled jobs (`cron.job`, `ehlaqly-*`): run again the last `cron.schedule` of each job in `supabase/migrations`;
   - the Vault secrets `cron_secret` and `push_flush_url` (without them no notification is sent);
   - live updates: `alter publication supabase_realtime add table public.tickets, public.notifications, public.booking_chat_events;`
   - the photo files of the storage buckets (only their list is in the dump; `shop-photos` files are in the `<name>-photos` artifact), and the Supabase Auth settings.
4. Check row counts of every `public` table and `auth.users` against the source, sign in
5. Write the date, the backup used, the time it took and any error in the readiness checklist below.

## First response switches (no deploy needed)
- **Stop new bookings and sign-ups:** admin «الأمان» → «المفاتيح والصيانة» → `maintenance` on, with a message (after `20261212000222_feature_flags_maintenance`). Shops keep serving the customers already booked.
- **Roll back the app only:** Railway → the service → Deployments → the last good deployment → «Redeploy». Safe when the database changes since then are additive (all phase 15 ones are: the old screens never call the new functions).

## Phase 15 changes and how to undo each
Every undo is a **new** migration on `main` (never edit an applied one). Run it only with the owner's approval, after a backup.

| Migration | What it changes | Undo (forward migration) | Data kept |
|---|---|---|---|
| `20261212000136_security_audit_fixes` | `push_subscribe` accepts only push services; table check on `push_subs`; `pay_read` policy limited | Re-create `push_subscribe` from `20261121000000_shop_tools.sql`; `alter table push_subs drop constraint push_subs_endpoint_service`; re-create `pay_read using (true)` (re-opens F-01 / F-02, so only as a last resort) | Rows with a non-push endpoint were deleted on apply; browsers re-register by themselves |
| `20261212000221_platform_roles_mfa_audit` | Platform roles, `is_admin()` with 2FA, 34 `admin_*` functions check `platform_can`, audit log triggers | Re-create `is_admin()` and `whoami()` from `20261115000000_init.sql` / `20261116000200_admin_listings.sql`, and each `admin_*` function from the file `node scripts/db-map.cjs NAME` printed before this migration (the migration names it above each function). Drop the `platform_audit` triggers if they slow writes. Keep the tables | `platform_roles` and `platform_audit_log` stay (the log can never be deleted, by design) |
| `20261212000222_feature_flags_maintenance` | `feature_flags`, `maintenance_guard` triggers on `tickets` and `shops` | `drop trigger maintenance_guard on tickets; drop trigger maintenance_guard on shops;` (or just turn `maintenance` off) | `feature_flags` stays |
| `20261212224957_barber_home_modules` (PR #388; applied Staging + Production 2026-12-13) | Adds `module_hide` / `module_order` to `shop_home_prefs`, the authenticated `shop_home_modules_set` RPC and extra keys in `shop_home_status`. No booking, money, plan or subscription data changes. | App-only rollback is safe: the previous app ignores the extra JSON keys and never calls the new RPC. Full schema reversal requires a new forward migration to drop the RPC and columns; that deletes only the new per-person module layout preferences and requires a fresh backup and explicit owner approval. | Existing card preferences, invoices, bookings, money and subscription data remain; only new module layout preferences are lost if the schema is reversed. |
| `20261213000100_home_module_helper_search_path` (PR #389; applied Staging + Production 2026-12-13) | Pins `search_path = public` on the two internal immutable home-module key helpers and reasserts that browser roles cannot execute them. No data or return-type change. | No application rollback required. If a compatibility issue is proven, restore the previous helper definitions with a reviewed forward migration; do not remove the preference columns or setter. | No data changes; existing card and module preferences remain intact. |

## Admin locked out by 2FA
If the owner loses the authenticator app:
1. Supabase dashboard → Authentication → Users → the owner's account → remove the MFA factor. With no factor and the switch off, the password session works again.
2. If the switch «2FA required» is on, also run in the SQL editor: `update app_settings set value = 'false' where key = 'admin_mfa_required';` (this change is written to the audit log with no actor).
3. Sign in, enroll a new authenticator app in «الأمان», and turn the switch on again.

### Staging migrations and uptime check, 2026-12-10

- `node scripts/db-migrate.cjs --staging` applies `main`'s migrations to the staging project (`STAGING_DATABASE_URL`), with the same rule as production: only from an up-to-date `main`. `--check --staging` lists what staging lacks. Keep staging level with production after each migration.
- `.github/workflows/uptime.yml` checks `/`, `/api/health` and `/login` every 10 minutes. A failed run is the alert: GitHub e-mails the owner of the schedule and the run shows red in Actions. Free. Error tracking: Sentry (R27.9), live on production since 2026-12-15 (project `ehlaqly-web`).

### Rollback compatibility, 2026-12-10 (review of migrations 331–358, not executed)

Reverting the app to an earlier `main` keeps the database as it is, so an old app runs on the new schema.
No migration from 331 to 358 drops or renames a table or column, or makes a column stricter: they add
tables, columns, functions and triggers, and two of them widen CHECK constraints (coupons 339, shop
location 358). Customer and barber screens of an older app keep working.
Four admin functions changed their arguments (the old version was dropped): `admin_coupon_save` (339),
`admin_audit_log` (340), `admin_bookings` (342), `admin_shop_support_start` (348). An app older than
those migrations shows an error on those admin screens only. So: rolling the app back one or two
releases is safe; going back before 339 needs those admin screens avoided until the app is current again.

### Monitoring plan for the first 72 hours after launch (L08-11)

Draft. The owner still has to name who follows each row.

| What | Where | How often | Act when |
|---|---|---|---|
| Site is up | GitHub e-mail from `uptime.yml` (every 3 hours), `/api/health` by hand | First day: every hour. Then every 3 hours | Any failure lasting 5 minutes |
| New errors | Sentry, project `ehlaqly-web`, unresolved | First day: every 2 hours. Then twice a day | A new unhandled error on booking, sign-in or the barber desk |
| Server | Railway → `ehlaqly` → Metrics and `logs{level=error "failed"}` | Twice a day | Memory over 1 GB, or repeated 5xx |
| Database | Supabase → Reports and Logs | Twice a day | Repeated 5xx or 522, or the database over 400 MB of 500 |
| Codes | BeOn balance, `BeOn send failed` in the Railway log | Twice a day | More than 3 failures in 10 minutes |
| Bookings | Admin home and the support desk | Three times a day | Requests expiring without a reply, or an unanswered ticket |

Expected noise: `npm error signal SIGTERM` on every deploy, `failed-to-find-server-action` (outside requests, the app has no
server actions), and `executors/200.js` in Sentry (a browser extension).
If a release is the cause, redeploy the previous one in Railway first and investigate after.
