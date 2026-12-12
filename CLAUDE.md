# احلقلي (Ehlaqly)

Use [the remaining execution plan](docs/REMAINING_EXECUTION_PLAN.md) alongside [the master register](docs/MASTER_REQUIREMENTS.md). Check origin/main and open changes before choosing a requirement.


> **AI agents: read [`AGENTS.md`](AGENTS.md) first** (workflow, the README checklist, and who to ask when stuck).
> **Work follows the owner's master plan** (15 phases). The plan files, all in `docs/`:
> - [`MASTER_REQUIREMENTS.md`](docs/MASTER_REQUIREMENTS.md): every requirement as a checklist (✅ / ⬜), the conflicts C-00 … C-16 and the security findings S-01 … S-06. **The source of truth**: update its row in the same commit as the work.
> - [`IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md): the order of work (steps 1 – 9) and the owner's decisions.
> - [`PROGRESS_TRACKER.md`](docs/PROGRESS_TRACKER.md): one line per phase, and the log of what was done.
> - [`SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md): the security findings and the remaining security work.
> - [`HANDOFF.md`](HANDOFF.md): where the work stands right now. Read it first; update it every hour of work and at the end of every session (AGENTS.md §0).
>
> On a conflict with a live rule the plan wins (#105). One phase at a time: a branch from `main`, a PR, CI green, merge, then apply the migrations from an up-to-date `main` (AGENTS.md §3). **Staging, backups and the rollback plan are the very last item of every plan**, after all other work.

Egyptian barber-booking app: customers find nearby barbers, book a turn now or at a chosen time. Barbers pay a monthly plan; customers never pay احلقلي.
Live: https://ehlaqly.com (Railway; ehlaqly.vercel.app only redirects there) · Owner speaks Egyptian Arabic — reply in Arabic, short and plain.

## Stack
- Next.js 16 (App Router) + React 19 + Tailwind 4 + TypeScript. One CSS file: `src/app/globals.css` (colour tokens on `:root`, dark mode).
- Supabase (Postgres 17, Frankfurt). All rules live in the database: SECURITY DEFINER functions + RLS on every table.
- Hosted on **Railway** (project `resourceful-charisma`, EU West), domain ehlaqly.com (Hostinger DNS). A push to `main` builds a new deployment that waits for approval: after each merge open the Railway project and press **Deploy** (if it hangs on «Waiting for CI», use Ctrl+K → «Deploy latest commit»). Merge only green PRs. Email through Resend (Railway blocks SMTP). See `docs/railway.md`. PWA (`public/sw.js`, `public/manifest.webmanifest`) and a Google Play TWA (package `com.ehlaqly.app`).

## Commands (Windows, Git Bash)
Node is not on PATH by default — prefix commands:
```bash
export PATH="/c/Program Files/nodejs:$PATH"
npx tsc --noEmit -p .          # type-check (ignore errors under .next/)
npx vitest run                 # all tests (PGlite in-memory Postgres for DB tests)
NEXT_TELEMETRY_DISABLED=1 npx next build
npx next start -p 3100         # local server — use 3100, 3000 is often taken
node scripts/db-migrate.cjs    # apply new supabase/migrations/*.sql to the real DB (tracked in _migrations)
# deploy: after merge, Railway → Deploy (or Ctrl+K → «Deploy latest commit» if it waits for CI)
```
- In PowerShell terminals `npx.ps1` is blocked: use `npx.cmd`.
- Before rebuilding, stop the old `next start -p 3100` process (stale servers serve mismatched chunks → ChunkLoadError).

## Layout
- `supabase/migrations/` — schema and every business rule, in order. Never edit an applied migration; add a new one. Create it with `node scripts/new-migration.cjs <name>`: the timestamp must sort AFTER every existing file (older files carry future dates, so "current UTC" alone can sort too early). CI fails a PR whose new migration sorts before `main`'s latest, or that clashes with another timestamp; `db-migrate.cjs` refuses a pending file that sorts before an applied one. Apply migrations ONLY from an up-to-date `main` after merge: `db-migrate.cjs` refuses any other branch, because a migration from an unmerged branch in the shared DB makes the database run code that is not on `main`.
- `src/lib/sb.ts` — browser Supabase client, `call(rpc)`, phone sign-in/sign-up/reset helpers.
- `src/lib/server/otp.ts` — WhatsApp OTP (server only). `src/lib/phone.ts` — country picker + E.164.
- `src/app/api/*` — server routes: `account`, `otp/send`, `password/reset`, `nearby`, `place`, `places/photo`.
- Customer: `src/app/(customer)/` (`s/[slug]` shop page via `components/LiveShop.tsx`, `r/[id]` request status).
- Barber: `src/app/barber/page.tsx` (tier 3 «محل بسيط» phone desk / tiers 2–1 system desk). Admin: `src/app/admin`.
- Device state: `src/lib/session.tsx` (`useSession`): a mirror of the Supabase sign-in (kept in sync by `SessionSync`) and the customer's chosen location. Never trusted for data; the database rules are. The old localStorage demo store was removed (#4); `/shop`, `/q/…`, `/tv/…` redirect to the real pages (`next.config.ts`).

## Domain rules (keep in sync between SQL and TS)
- Booking = request until the barber accepts (or auto-accept on system tiers). Accepted → ticket numbers; counted on the plan at acceptance. Groups all-or-nothing.
- Appointments: half-hour slots, capped by chair count; join the queue 15 min before.
- Plans (current values; **the only source is the `plans` table**, read through `plans_public` / `src/lib/plans.ts`; never write a price or limit in UI code). Four plans, price · tickets a month · staff / chairs: `system` «سيستم» EGP 150 · – · 5 / 5 (internal desk only: hidden from customers by `shop_listed()`, no platform bookings, no referral rewards, not on the trial); `start` «الأساسي» EGP 500 · 500 · 1 staff, no chair limit (tier 3, simple); `pro` «الاحترافي» EGP 1,000 · 2,000 · 15 / 15 (tier 2); `chain` «بيزنس» EGP 5,000 · unlimited · 50 / 50 (tier 1). Keys never change; staff and chair limits are enforced by trigger `chairs_plan_limits` (hint `plan_limit`), set by `admin_set_plan_limits`. To change a price: admin dashboard «أسعار الباقات» (`admin_set_plan`: EGP multiple of 50 → `plans.usd` × the fixed 50 in `plan_quote`); every screen follows within 5 minutes. Yearly = 10 months. Launch offer (R19.8): shops approved before the launch day are free until `app_settings.launch_offer.free_until` (default 1 Feb 2027; admin «عرض الافتتاح»), after it a 1-month free trial from activation; the shop's FIRST paid month 50% off (`plans.discount_pct`, `plan_quote_for`), then normal price. After a paid period: 7 days of `grace`; sending payment proof while locked opens 7 temporary days once per shop (`subscriptions.temp_*`).
- Paying a plan: Vodafone Cash / InstaPay transfer to احلقلي numbers (`app_settings.pay_targets`, set in admin). Barber sends payer + reference (`plan_payment_sent`); admin confirms (`admin_confirm_payment` → `settle_invoice`). New quotes use a fixed 50 EGP per USD. Existing invoices retain the amount originally quoted.
- Phones stored Egyptian-local `01…` or E.164 `+…`; sign-in email is `<e164 digits>@phone.ehlaqly.app`.
- Home visits («حلاقة في البيت») were REMOVED on 2026-11-30 (owner's decision): no screen, `/visit` redirects to `/bookings`, and migration `home_visits_off` closes every `home_*` RPC to browser roles. Tables and old rows stay. Don't bring it back unless the owner asks.
- Receipts (فواتير): the barber logs any customer (name/phone optional, source street/regular/app/phone/home). Shop book-keeping only, never counted on the plan. Report = receipts + finished bookings without a receipt.
- Push: `notify_user` writes `notifications`; `/api/push/flush` sends them to `push_subs` (pg_cron + pg_net call it every minute). Env: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
- Shop photos: bucket `shop-photos`, uploaded only through `/api/shop-photo` (owner check on the server).

## Database map (read before touching SQL)
Many functions are redefined in later migrations; **the last file that defines a function wins**. Before changing one, run `node scripts/db-map.cjs NAME` (prints the file with the live version of every overload, or says it was dropped) and copy THAT version into your new migration. Copying an older one brings back bugs that were already fixed. New functions start closed to anon / authenticated: grant execute by name to the roles that call it (a new anon one also goes on `ANON_FUNCTIONS` in `src/lib/db.billing.test.ts`).
- Permission helpers: `require_user()` (signed in), `require_staff(shop)` (owner, a linked chair, or admin), `require_owner(shop)` (owner or admin), `is_admin()`. Owner/staff rights ignore a shop with `shops.deleted_at`.
- Ticket statuses: `requested` → (`rejected`|`expired`|`booked`|`queued`) → `called` → `serving` → `done` → `paid`; also `cancelled`, `no_show`. "Live" = requested/booked/queued/called/serving. One row per person; a booking = `group_id`.
- Two kinds of invoice: `invoices` = احلقلي's plan invoices to the shop (pending/paid/failed/void); `receipts` = the shop's own cashier invoices (never deleted, only voided; a trigger blocks delete while the shop exists).
- FKs: almost everything `on delete cascade` from `shops`, so **never hard-delete a shop or profile in app code** — it wipes bookings, invoices and reviews. Deletion is soft: customers via `delete_my_account()` (+ `/api/account/delete`), barbers/owners via `admin_delete_account()` (+ `/api/admin/delete-account`, admin dashboard «مسح حساب حلاق أو صاحب محل»). Both set `profiles.deleted_at`, null the phone, name → «زبون»; the route bans the login and renames its email so the phone can sign up again. A deleted shop is hidden, unverified, can't be re-verified (trigger `shops_deleted_guard`).
- Internal functions (triggers, `*_tick`, `settle_invoice`, `notify_user`…) are revoked from `public/anon/authenticated` in a `do $$ … $$` block at the end of their migration; do the same for new internal helpers.
- Errors the UI branches on carry `hint = '<code>'`; add the code to `ErrorCode` in `src/lib/errors.ts`.

## Testing changes
- DB tests: `as(uid)` sets `auth.uid()`; `one(sql)`, `fails(sql)` (returns the error message). Fixed user ids at the top of the file; new `describe` blocks must use ids not used anywhere else in the file (grep first — `auth.users` insert fails on a duplicate). Tests share one database and run in file order, so leave shared state (the main `shop`) as you found it.
- Building in a `.claude/worktrees/*` checkout: it has no `node_modules`; link the main one (`New-Item -ItemType Junction node_modules -Target S:\Repos\ehlaqly\node_modules`). Turbopack refuses the link, so build locally with `npx next build --webpack`; CI runs the normal build.
- Add DB tests to `src/lib/db.billing.test.ts` (it loads all migrations except cron_and_lock). Run all tests + type-check + build before saying done.
- Live checks against the real DB go through throwaway scripts that delete everything they create.
- Full dev test data: `node scripts/seed-dev.cjs` (shops `Hamed (test)` / `Maher (test)`, admin `admin@ehlaqly.test`, owners, a worker, customers on `0159999xxxx`, bookings, a pending plan payment), all made through the real RPCs as each user; prints a check report. `--remove` deletes exactly that data. Password: `SEED_DEV_PASSWORD` in `.env.local`. Remove before launch.
- Local OTP testing: start the server with `OTP_DEV_ECHO=1` (returns the code instead of WhatsApp; ignored on Railway/Vercel).

## Security (hard rules)
- Browser roles read only granted columns of `shops` (not `invite_code`), `chairs` (not `profile_id`, `commission_pct`) and `reviews` (not `customer_id`). A new column on these tables is invisible to the browser until a migration grants it. Never `select *` on them from the client.
- Secrets live only in `.env.local` (git-ignored) and Railway variables. Never print, log, commit or send keys, tokens, DB URLs or passwords.
- Never put the service role key or `GOOGLE_MAPS_API_KEY` / `WHATSAPP_*` in client code or `NEXT_PUBLIC_*`.
- Don't enter the owner's passwords, payment details or ID documents anywhere; don't accept terms or add billing without asking.
- No fake shops or scraped Google data shown as real; Google data is fetched per view, never stored.

## Machine
- C: drive is almost full and memory is sometimes low: no big installs (no .NET SDK, no Android build tools). Keep `node_modules` lean.

## Open items
- **Not launched: in development** (2026-11-30). ehlaqly.com is deployed for testing; the accounts and shops in the database are the team's and testers', not customers. It is built to go to production and be sold, so work to production standards (tests, migrations, security, no shortcuts). Never delete the team's accounts in tests or scripts; `node scripts/seed-dev.cjs --remove` touches only the `0159999xxxx` / `admin@ehlaqly.test` accounts.
- Phone check is ON: a 6-digit WhatsApp code sent by BeOn (`PHONE_CHECK=beon`, `src/lib/server/beon.ts`); `GET /api/otp/send` shows which channel is live. Other modes (`sms`, `whatsapp`, `wa-reverse`) stay in the code: `src/lib/server/phone-check.ts`, `docs/auth-methods.md`.
- Supabase sign-in on: Google, e-mail, anonymous («دخول سريع»). New customer accounts are made by phone only; Google signs in an existing account or is linked after (C-09, #110). Every new account ticks the terms (`profiles.terms_version`, #122). Apple and Facebook off. Barbers and workers need a linked e-mail (`has_gmail`) before opening or joining a shop.
- Google Places key not set (needs Places API (New)). Paymob not connected. Support: WhatsApp +201141036287, ehlaqly.eg@gmail.com (src/lib/support.ts).
- The live state drifts faster than these docs: before stating what is on or off, check it (`GET /api/otp/send`, Supabase `/auth/v1/settings`, `node scripts/db-migrate.cjs --check`).
