# احلقلي (Ehlaqly)

For any launch task, read [the launch tracker](docs/LAUNCH.md) first. Claim its stable ID in the draft PR, update its checkbox, counts and dated log in the same PR at each milestone and before stopping, including blocked or partial work. Record the environment, revision, evidence and next action. Keep unverified items unchecked. Preserve other agents’ entries.

> **AI agents: read [`AGENTS.md`](AGENTS.md) first** (workflow, PR rules, the README checklist, who to ask when stuck), then [`HANDOFF.md`](HANDOFF.md) (where the work stands; update it every hour of work and at the end of every session; keep it short). [docs/README.md](docs/README.md) is the map of every doc; `docs/archive/` is history only.
> Check `origin/main`, open PRs and open issues before choosing work: the live state moves faster than these docs.

Egyptian barber-booking app: customers find nearby barbers and book a turn now or at a chosen time. Barbers pay a monthly plan; customers never pay احلقلي.
Live: https://ehlaqly.com (Railway; ehlaqly.vercel.app only redirects there). Repo: **`7amedgaming-dot/ehlaqly`** (moved from `mediazone2025-web` on 2026-12-12). The owner speaks Egyptian Arabic: reply in Arabic, short and plain.

## Plan and tracking files
- [`docs/MASTER_REQUIREMENTS.md`](docs/MASTER_REQUIREMENTS.md): every requirement as a checklist (✅ / ⬜), conflicts C-00 … C-16, security findings S-01 … S-06. **The source of truth**: update its row in the same commit as the work. On a conflict with a live rule the plan wins (#105).
- [`docs/LAUNCH.md`](docs/LAUNCH.md): the launch tasks and their dated log, **the one task tracker**. [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) (order of work, owner decisions, doc conflicts D-01 …), [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md).
- Session state: `HANDOFF.md` only. The old trackers (`PROGRESS_TRACKER`, `REMAINING_EXECUTION_PLAN`, `MASTER_EXECUTION_TRACKER`, `PROJECT_COMPLETION_HANDOFF`, `plan.md`, `AI_CONTINUE_PROMPT` …) are in `docs/archive/`; `docs/archive/AI_CONTINUE_PROMPT.md` still records what the owner authorized.
- Work streams, each with its own plan doc:
  - Ehlaqly 2.0, 92 owner decisions: `docs/archive/EHLAQLY_V2_MASTER_PLAN.md`, `docs/archive/IMPLEMENTATION_STATUS.md` (89 done; 76 Apple sign-in deferred, 81 GPS on a real device partial; 72 Google shops on home cancelled).
  - Barber Smart Home A–F: `docs/archive/BARBER_SMART_HOME_PLAN.md`. A–E done; F open (plan/role matrix, branch switching, performance, signed-in visual review).
  - Subscription V2: `docs/SUBSCRIPTION_V2_PLAN.md` (handoff and test report in `docs/archive/`). Private schema `subscription_v2`, **gate hard OFF**; phase 02b-2b-2b-2 and 03–12 open; issue #368 deferred until the new plans are ready.
  - Admin 3.0 (A3.1–A3.11, pending; A3.6/A3.7 are money decisions): `docs/ADMIN_3_MASTER_PLAN.md`. Refactor: `docs/archive/refactor.md` (closed 62/64; left: Supabase Auth rate-limit review, nonce CSP). Commercial rules: `docs/EHLAQLY_COMMERCIAL_RULES.md`. Marketing (MEDIA ZONE): MD-03 … MD-15 open, catalog is a preview only.
- No open P0. #356 (deleted-account isolation) closed 2026-12-16 by #570.
- One phase (or part) at a time, one PR each: branch from `main`, PR, CI green on the exact head, squash-merge, then deploy and apply migrations (AGENTS.md §3). **Staging, backups and the rollback plan are the very last item of every plan.**

## Stack
- Next.js 16 (App Router) + React 19 + Tailwind 4 + TypeScript (strict, `noUnusedLocals/Parameters`). Node ≥ 22.
- Supabase (Postgres 17). All business rules live in the database: SECURITY DEFINER functions + RLS on every table.
- Global CSS `src/app/globals.css` (colour tokens on `:root`); a few CSS modules/files for the Smart Home, shop setup, landing and intro. Font: Montserrat Arabic Bold 700, self-hosted (`src/fonts`).
- Maps: MapLibre + OpenFreeMap (`MapView.tsx`), no Google Maps on screen. Email: Resend (Railway blocks SMTP). Push: web-push (VAPID) + Firebase (Android app).
- Apps: PWA (`public/sw.js`, `public/manifest.webmanifest`); Android Capacitor shell `android-app/` (`com.ehlaqly.app`, `docs/android-app.md`; Play internal testing, closed test of 12 people × 14 days still needed); iOS shell `ios-app/` (`docs/app-store.md`, not submitted). `video/` = Remotion promo, excluded from tsc/lint.

## Environments
- **Production**: Railway project `resourceful-charisma`, service `ehlaqly`, domain ehlaqly.com (Hostinger DNS). Supabase `gpqklmywdycqwcrxexgv` (Frankfurt). Health: `/api/health`.
- **Staging**: Railway env `staging` → https://ehlaqly-staging-staging.up.railway.app (sleeps; no message/email/push keys). Supabase `ehlaqly-staging` `skqqziqnfvfwjjdbqavc` (Free, eu-west-1, a restored copy of production, no cron). Its migration ledger has one extra historical row (`20261212000357_booking_reminders_chat_arrival.sql`): keep it.
- **Deploy**: a merge to `main` does not go live by itself. Open Railway → service `ehlaqly` → Deployments → **Deploy**; if it sits on «Waiting for CI» while GitHub CI is green, Ctrl+K → «Deploy latest commit». Then confirm the deployed SHA and that ehlaqly.com opens. Rollback = redeploy the previous deployment (`docs/ROLLBACK_PLAN.md`). Maintenance switch: admin «الأمان» → «المفاتيح والصيانة».
- **Migrations**: staging first, then production, both only from an up-to-date `main` after the merge (`db-migrate.cjs --staging`, or the manual GitHub workflow «Staging database migrations»).
- **Backups**: `.github/workflows/backup.yml` nightly 02:30 Cairo, `pg_dump` of `public`, `auth`, `storage`, `subscription_v2` with grants, encrypted to `scripts/backup-cert.pem`, plus the `shop-photos` files as a second artifact (30 days; secret `BACKUP_DATABASE_URL`). The private key never enters the repo. Restore drill done 2026-12-24; restoring the grants is mandatory.
- Supabase stays on Free until the first paying shop, then Pro (owner).

## Commands (Windows, Git Bash)
Node is not on PATH by default:
```bash
export PATH="/c/Program Files/nodejs:$PATH"
npx tsc --noEmit -p .          # type-check (ignore errors under .next/)
npm run lint                   # ESLint flat config (CI runs it)
npx vitest run                 # unit + DB tests (PGlite in-memory Postgres)
npm run test:e2e               # Playwright against a fixture gateway (e2e/fixture-gateway.cjs); builds and starts the app itself
NEXT_TELEMETRY_DISABLED=1 npx next build
npx next start -p 3100         # local server; 3000 is often taken
node scripts/db-migrate.cjs [--check] [--staging]   # apply new migrations (tracked in _migrations); --check is read-only
node scripts/db-map.cjs NAME   # which migration holds the live version of a SQL function
node scripts/new-migration.cjs <name>               # new migration with a timestamp that sorts last
```
- PowerShell: `npx.ps1` is blocked, use `npx.cmd`.
- Stop the old `next start -p 3100` before rebuilding (stale servers serve mismatched chunks → ChunkLoadError).
- Worktrees under `.claude/worktrees/*` have no `node_modules`: link the main one (`New-Item -ItemType Junction node_modules -Target S:\Repos\ehlaqly\node_modules`); Turbopack refuses the link, so build locally with `npx next build --webpack` (CI runs the normal build).
- CI (`ci.yml`, required check `check`; skipped for docs-only changes `**/*.md`/`docs/**`, not re-run on label changes): migration order vs base, `npm audit --audit-level=high`, tsc, lint, vitest, plus the Playwright job (the only build: `npm run build` inside it). Other workflows: `backup.yml`, `uptime.yml` (every 3 hours: `/`, `/api/health`, `/login`, and `/api/nearby`, the one that reaches the database), `staging-migrations.yml` (manual, main only), `android.yml`, `ios.yml`, `landing-webkit.yml` (PRs only; manual on main). The repo is public since 2026-12-14 (Actions minutes free); keep secrets out of commits, issues and logs. `main` is not branch-protected: never push to it, merge only green PRs.

## Layout
- `supabase/migrations/`: the schema and every business rule, in file-name order (~223 files). Never edit an applied migration; add a new one with `new-migration.cjs` (older files carry future dates, so "current UTC" alone can sort too early). CI fails a PR whose migration sorts before `main`'s latest or clashes with another timestamp; `db-migrate.cjs` refuses any branch but an up-to-date `main`.
- `src/lib/database.types.ts`: generated public schema; `src/lib/database-types.manifest.json` holds the git blob of every migration and of the types file. **Every new or changed migration needs the manifest refreshed, and the types file updated when it changes a function** (`database-types.test.ts`, and the DB test «generated types match the migrations» compares every function and argument name).
- `src/lib/sb.ts`: browser Supabase client, `call(fn, args)` typed by `RpcName` (argument names checked by `rpc-args.test.ts`), `callOr` (fallback when the RPC is not deployed yet), phone sign-in helpers. A `session_ended` error signs the device out.
- `src/lib/server/` (all `import 'server-only'`): OTP/phone check (`otp.ts`, `phone-check.ts`, `beon.ts`, `sms.ts`, `wa-verify.ts`), mail, push flush + FCM, account deletion, plans, `db-down.ts` (503 when the DB is down), `accounts.ts` (`requestUser`: refuses deleted/suspended accounts).
- `src/app/api/*`: account (+delete, discard-social), admin (delete-account, purge-shop), booking-chat image, email, health, marketing enquiry, nearby, otp, password, phone link, place(s), push/flush, shop-photo, signin, verify, whatsapp webhook.
- Customer: `src/app/(customer)/` (`explore`, `s/[slug]` shop page via `components/LiveShop.tsx` + `components/shop/*`, `r/[id]` request status, `b/[id]`, `bookings`, `ticket`, `account`, `share/[token]`). Also `/area/[area]` SEO pages, `/barbers` (plans), `/app` (APK + install), legal pages (Arabic only).
- Barber: `src/app/barber/page.tsx` → `components/barber/desk/*` (Desk, `useDesk`, `desk_boot` RPC), `components/barber/accounts/*`, Smart Home (`HomeSummary`, `Customize`, `smart-home-lib.ts`), POS/quick sale, receipts, staff, inventory, plan payments.
- Admin: `src/app/admin` → `AdminDashboard.tsx` + `components/admin-dashboard/*` and `Admin*.tsx` (search Ctrl+K, CRM, support desk, payments, plans, flags with history and gradual rollout, security, listings, locations).
- Device state: `src/lib/session.tsx` (`useSession`, mirror of the Supabase sign-in kept in sync by `SessionSync`, plus the chosen location), `src/lib/prefs.ts` + `prefs-context.tsx` (look, language, notifications). Never trusted for data: the database rules are. `src/lib/live.ts`: the one shared realtime channel.
- Old demo routes redirect (`next.config.ts`): `/shop`, `/q/…`, `/tv/…`, `/screen/…`, `/visit`.

## Domain rules (keep SQL and TS in sync)
- Booking = request until the barber accepts (or auto-accept on system tiers). Accepted → ticket numbers, counted on the plan at acceptance (a later cancel/no-show stays counted). Groups all-or-nothing. Booking refs 1–999 per shop per day; shop time zone Cairo.
- Appointments: fixed 30-minute slots, 14-day window, capped by chair count; join the queue 15 min before. Owner simplification (2026-12-08): no breaks/holidays, no wait limit, no per-worker price or services, no invoice discount/promo/tip boxes; a chair = number + barber name + open/closed.
- Queue: on Plus, Pro, Business and System; Startup and Basic have none.
- Plans: **the only source is the `plans` table** (read through `plans_public` / `src/lib/plans.ts`; wording in `catalog.ts`). Never write a price or limit in UI code. Current keys (six): `system` «سيستم» (internal desk only, hidden from customers by `shop_listed()`, no platform bookings, no referral rewards, 7 free days only), `startup` «ستارت أب» (tier 3), `start` «الأساسي» (tier 3), `plus` «بلس» (tier 2), `pro` «الاحترافي» (tier 2), `chain` «بيزنس» (tier 1, branches `shops.main_shop_id`, `plans.branch_usd`). Keys never change. Staff/chair limits: trigger `chairs_plan_limits` (hint `plan_limit`), set by `admin_set_plan_limits`. Prices: admin «أسعار الباقات» (`admin_set_plan`, EGP multiple of 50 → `plans.usd` × fixed 50 EGP/USD in `plan_quote`); screens follow within 5 minutes. Yearly = 10 months.
- Offers (R19.8, owner 2026-12-22): shops registered up to 30 Dec 2026 (Cairo) are free until `app_settings.launch_offer.free_until` (1 Feb 2027); from `launch_on` (31 Dec) 7 free days on every plan, then the first paid month 50% off the original price (`plan_quote_for`). System Only: 7 free days from approval, no discount, coupon or deal. Once per owner, by account or phone (`offer_used_elsewhere`); shops from before `once_from` are not checked. Screens read `plans_public().trial`, never a date in the code. After a paid period: 7 days `grace`; sending payment proof while locked opens 7 temporary days once per shop (`subscriptions.temp_*`). A locked shop disappears from search and takes no new bookings; accepted bookings continue.
- Paying a plan: manual Vodafone Cash / InstaPay transfer to احلقلي accounts (`app_settings.pay_targets.accounts`, 1–6, admin `admin_set_pay_accounts`; `app_settings.manual_pay`). The barber sends payer + receipt image (no separate transaction reference field; legacy references preserved) (`plan_payment_sent` / `submit_subscription_transfer_to`); the admin confirms (`admin_confirm_payment` → `settle_invoice`). Invoices keep the amount first quoted. Paymob is **retired** (owner 2026-12-15, R19, #511): no online gateway, `paymob_*` functions dropped by `20261215182708_retire_paymob.sql`, new `provider = 'paymob'` invoices refused; history (`invoices.paymob_order`, `paymob_events`, the closed `paymob_clearing` treasury) kept.
- Shop roles: `chairs.role` manager/cashier/accountant/barber/custom, checked by `require_shop_perm`. Platform roles + permissions for the admin team (`platform_audit_log`).
- Receipts (فواتير): the shop's own cashier book-keeping (never deleted, only voided), never counted on the plan. Offline quick sales are queued per account + shop.
- Guests book with name + phone and a WhatsApp code once per device (`enforce_guest_booking_limits`, hint `phone_unverified`; admin switch `guest_booking_code_off`).
- Booking chat, reminders and «I've arrived»: `BookingChat.tsx`, private bucket `booking-chat`. Shop photos: public bucket `shop-photos`, uploaded only through `/api/shop-photo`.
- Location 2.0: `shops_search`, governorate + city on the shop place, `location_listed` (hint `location_unverified`), OSM listings imported into `listings` (`scripts/import-osm.cjs`, `docs/OSM_IMPORT_GUIDE.md`). Google Places is off: `GOOGLE_MAPS_API_KEY` is empty, and that key is the only switch (setting it turns Google on for every visitor at once; there is no flag); Google data is fetched per view, never stored.
- Push: `notify_user` writes `notifications`; a statement trigger calls `/api/push/flush` through `pg_net` (Vault `cron_secret` + `push_flush_url`) and pg_cron retries every minute; the route requires header `x-cron-secret` = `CRON_SECRET` (`push_claim` / `push_finish`). Cron `ehlaqly-hours` runs `shops_hours_tick` every minute.
- Phones stored Egyptian-local `01…` or E.164 `+…`; sign-in email is `<e164 digits>@phone.ehlaqly.app` (alias sign-ups need `app_metadata.made_by=ehlaqly-server`).
- Removed by the owner, don't bring back unless asked: home visits («حلاقة في البيت», 2026-11-30; `/visit` → `/bookings`, `home_*` RPCs closed), TV/queue screen, QR on the booking ticket, coupon code on the shop invoice, supplies consumption, Google shops on the customer home, a public «اتصال» button on the shop page.
- UI defaults (owner): the app opens in light Liquid Glass even on a dark device (`DEFAULT_PREFS` in `src/lib/prefs.ts`); primary buttons blue (`--accent`). All client text goes through `t()` (`src/lib/i18n.ts`, `i18n-en.ts`, enforced by `i18n-coverage.test.ts`); legal and SEO pages stay Arabic only.

## Database map (read before touching SQL)
Many functions are redefined in later migrations; **the last file that defines a function wins**. Before changing one run `node scripts/db-map.cjs NAME` and copy THAT version into the new migration; an older copy brings back fixed bugs.
- **Closed by default** (since `20261212005745_close_function_grants.sql`; table grants revoked by migration 318): grant `execute` by name to the roles that call a new function (a new anon one also goes on `ANON_FUNCTIONS` in `src/lib/db.billing.test.ts`), and grant table columns explicitly. Revoke internal helpers (triggers, `*_tick`, `settle_invoice`, `notify_user`…) from `public/anon/authenticated`.
- Permission helpers: `require_user()`, `require_staff(shop)`, `require_owner(shop)`, `is_admin()`, `require_shop_perm`. They also check that the JWT session still exists (hint `session_ended`, migration 325) and refuse deleted or suspended accounts. Owner/staff rights ignore a shop with `shops.deleted_at`. RLS helpers `my_staff_shop_ids()` / `my_owned_shop_ids()`.
- Ticket statuses: `requested` → (`rejected`|`expired`|`booked`|`queued`) → `called` → `serving` → `done` → `paid`; also `cancelled`, `no_show`. "Live" = requested/booked/queued/called/serving. One row per person; a booking = `group_id`. TS type in `src/lib/types.ts`.
- Two kinds of invoice: `invoices` = احلقلي's plan invoices to the shop (pending/paid/failed/void); `receipts` = the shop's cashier invoices (a trigger blocks delete while the shop exists).
- FKs cascade from `shops`, so **never hard-delete a shop or profile in app code**. Deletion is soft: customers via `delete_my_account()` (+ `/api/account/delete`); barbers/owners via `admin_delete_account()` (+ `/api/admin/delete-account`) with a 30-day delay (R8.12). Both set `profiles.deleted_at`, null the phone, name → «زبون»; the route bans the login and renames its email so the phone can sign up again. A deleted shop is hidden and can't be re-verified (`shops_deleted_guard`).
- Errors the UI branches on carry `hint = '<code>'`; add the code to `ErrorCode` in `src/lib/errors.ts` (a test compares them).

## Testing changes
- DB tests live in `src/lib/db.billing.test.ts` (~10k lines; loads every migration except `cron_and_lock`). `as(uid)` sets `auth.uid()`; `one(sql)`, `fails(sql)`. New `describe` blocks need user ids not used anywhere else in the file (grep first). Tests share one database in file order: leave the main `shop` as you found it.
- Run all tests + type-check + lint + build before saying done; e2e for UI flows.
- Live checks against a real DB go through throwaway scripts that delete everything they create, on staging first.
- Local OTP testing: start the server with `OTP_DEV_ECHO=1` (returns the code; ignored on Railway/Vercel).
- `node scripts/seed-dev.cjs --staging` makes dev test data through the real RPCs (`0159999xxxx`, `admin@ehlaqly.test`, password `SEED_DEV_PASSWORD` in `.env.local`); Preserve fixtures. Cleanup can cascade and requires explicit owner approval and a backup. It was removed from production on 2026-12-10: don't seed production again.

## Security (hard rules)
- Browser roles read only granted columns of `shops` (not `invite_code`), `chairs` (not `profile_id`, `commission_pct`) and `reviews` (not `customer_id`). A new column is invisible to the browser until a migration grants it. Never `select *` on them from the client.
- Secrets live only in `.env.local` (git-ignored; see `.env.example`), Railway variables and GitHub secrets. Never print, log, commit or send keys, tokens, DB URLs or passwords.
- Never put the service role key, `GOOGLE_MAPS_API_KEY`, `WHATSAPP_*`, `BEON_*`, `PAYMOB_*`, `CRON_SECRET` or Firebase keys in client code or `NEXT_PUBLIC_*`.
- Don't enter the owner's passwords, payment details or ID documents; don't accept terms or add billing.
- No fake shops or scraped Google data shown as real.
- Needs an explicit yes from the owner: deleting test data, any hard delete, any cost, new money decisions. Routine code, merges after exact-head CI, staging-first migrations, production migrations/deploys and backup checks are already authorized (`docs/archive/AI_CONTINUE_PROMPT.md`).

## Current state (2026-12-13; check before stating, it drifts)
- **Not launched: in development.** ehlaqly.com is live for testing; accounts and shops are the team's and testers' (around 40 trial subscriptions). Built to be sold: production standards, no shortcuts. Never delete the team's accounts in tests or scripts.
- Phone check ON: 6-digit WhatsApp code via BeOn (`PHONE_CHECK=beon`), Egypt +20 only (`OTP_COUNTRIES`), `OTP_GLOBAL_DAILY` 500; other modes stay in code (`docs/auth-methods.md`). Passwords 6+ (owner 2026-12-23). Check with `GET /api/otp/send`.
- Sign-in: phone, Google (signs in an existing account or is linked after, C-09), e-mail, anonymous («دخول سريع»). New customer accounts are made by phone only; every new account ticks the terms (`profiles.terms_version`). Apple deferred by the owner, Facebook off. Barbers and workers need a linked e-mail (`has_gmail`) and phone before opening or joining a shop (`GmailGate`, `PhoneGate`).
- Admin 2FA: code exists (`admin_mfa_required`), the owner cancelled enforcing it on 2026-12-07 (accepted risk).
- Off until configured: Google Places, Firebase push for the Android app. Meta Pixel (`NEXT_PUBLIC_META_PIXEL_ID`) is on in production (seen 2026-12-22). R9.5 Google branding waits on the owner.
- Support: WhatsApp +201141036287, ehlaqly.eg@gmail.com (`src/lib/support.ts`). Stuck → «بلّغ عمك ماهر» (AGENTS.md).

## Machine
- C: drive is almost full and memory is sometimes low: no big installs (no .NET SDK, no Android build tools; Android/iOS builds run in GitHub Actions). Keep `node_modules` lean.

## Facts verified from the code (full read, 2026-12-13)
- Barbers/owners can start their own deletion at `/delete-account` (`account_deletion_start` / `_cancel`, 30 days); due ones run from `/api/push/flush` (`flushDueAccountDeletions`). Admin also has a real hard delete of a shop: `/api/admin/purge-shop` → `admin_purge_shop` (owner decision 2026-12-08, fresh 2FA).
- `is_admin()` = platform role `super_admin`/`admin` + 2FA level (`platform_aal_ok`); other staff roles use `platform_can(perm)`. `whoami.is_admin` is true for any platform role.
- `subscription_v2.release_gate.v2_enabled` has `check (not v2_enabled)`: turning V2 on needs a migration. The `scripts/subscription-v2-*.sql` and `deleted-account-isolation-checks.sql` scripts WRITE (enable the gate, change prices): run them only inside `begin; … rollback;` on staging.
- Push also goes to Android FCM tokens (`push_tokens`, `src/lib/server/fcm.ts`). E-mail codes last 5 min, phone codes 10 min.
- `seed-dev.cjs` requires --staging and the exact staging API URL in .env.local. Check the target separately for `import-osm.cjs` and `location-dry-run.cjs`.
- CSS: `globals.css` plus `src/app/barber/barber.css` and a few module/landing CSS files.
- Tests: PGlite runs every RPC as superuser, so a missing `grant execute` is only caught by explicit `has_function_privilege` checks (e.g. `ANON_FUNCTIONS`). `db.test.ts` loads only the init migration.
- Known open bugs from the 2026-12-13 review are listed in that PR; don't assume they are fixed.
