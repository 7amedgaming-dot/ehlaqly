# احلقلي (Ehlaqly)

> **AI agents: read [`AGENTS.md`](AGENTS.md) first** (workflow, the README checklist, and who to ask when stuck).
> **🛑 FEATURE FREEZE since 2026-11-29: do not add any new feature.** Only fix, test, finish and simplify what exists. Details and what to do when asked for a feature: `AGENTS.md` section 0.

Egyptian barber-booking app: customers find nearby barbers, book a turn now or at a chosen time, or ask a barber to come home. Barbers pay a monthly plan; customers never pay احلقلي.
Live: https://ehlaqly.com (Railway; ehlaqly.vercel.app only redirects there) · Owner speaks Egyptian Arabic — reply in Arabic, short and plain.

## Stack
- Next.js 16 (App Router) + React 19 + Tailwind 4 + TypeScript. One CSS file: `src/app/globals.css` (colour tokens on `:root`, dark mode).
- Supabase (Postgres 17, Frankfurt). All rules live in the database: SECURITY DEFINER functions + RLS on every table.
- Hosted on **Railway** (project `resourceful-charisma`, EU West), domain ehlaqly.com (Hostinger DNS). **Every push to `main` deploys automatically**, so merge only green PRs. Email through Resend (Railway blocks SMTP). See `docs/railway.md`. PWA (`public/sw.js`, `public/manifest.webmanifest`) and a Google Play TWA (package `com.ehlaqly.app`).

## Commands (Windows, Git Bash)
Node is not on PATH by default — prefix commands:
```bash
export PATH="/c/Program Files/nodejs:$PATH"
npx tsc --noEmit -p .          # type-check (ignore errors under .next/)
npx vitest run                 # all tests (PGlite in-memory Postgres for DB tests)
NEXT_TELEMETRY_DISABLED=1 npx next build
npx next start -p 3100         # local server — use 3100, 3000 is often taken
node scripts/db-migrate.cjs    # apply new supabase/migrations/*.sql to the real DB (tracked in _migrations)
# deploy: automatic on every push to main (Railway). There is no manual deploy step.
```
- In PowerShell terminals `npx.ps1` is blocked: use `npx.cmd`.
- Before rebuilding, stop the old `next start -p 3100` process (stale servers serve mismatched chunks → ChunkLoadError).

## Layout
- `supabase/migrations/` — schema and every business rule, in order. Never edit an applied migration; add a new one. Create it with `node scripts/new-migration.cjs <name>`: the timestamp must sort AFTER every existing file (older files carry future dates, so "current UTC" alone can sort too early). CI fails a PR whose new migration sorts before `main`'s latest, or that clashes with another timestamp; `db-migrate.cjs` refuses a pending file that sorts before an applied one. Apply migrations ONLY from an up-to-date `main` after merge: `db-migrate.cjs` refuses any other branch, because a migration from an unmerged branch in the shared DB makes the database run code that is not on `main`.
- `src/lib/sb.ts` — browser Supabase client, `call(rpc)`, phone sign-in/sign-up/reset helpers.
- `src/lib/server/otp.ts` — WhatsApp OTP (server only). `src/lib/phone.ts` — country picker + E.164.
- `src/app/api/*` — server routes: `account`, `otp/send`, `password/reset`, `nearby`, `place`, `places/photo`.
- Customer: `src/app/(customer)/` (`s/[slug]` shop page via `components/LiveShop.tsx`, `r/[id]` request status, `visit` home visits).
- Barber: `src/app/barber/page.tsx` (tier 3 «محل بسيط» phone desk / tiers 2–1 system desk). Admin: `src/app/admin`.
- Device state: `src/lib/session.tsx` (`useSession`): a mirror of the Supabase sign-in (kept in sync by `SessionSync`) and the customer's chosen location. Never trusted for data; the database rules are. The old localStorage demo store was removed (#4); `/shop`, `/q/…`, `/tv/…` redirect to the real pages (`next.config.ts`).

## Domain rules (keep in sync between SQL and TS)
- Booking = request until the barber accepts (or auto-accept on system tiers). Accepted → ticket numbers; counted on the plan at acceptance. Groups all-or-nothing.
- Appointments: half-hour slots, capped by chair count; join the queue 15 min before.
- Plans (current values; **the only source is the `plans` table**, read through `plans_public` / `src/lib/plans.ts`; never write a price in UI code): start EGP 500/500 (tier 3, simple), pro EGP 1,000/2000 (tier 2), chain EGP 5,000/unlimited (tier 1). To change a price: admin dashboard «أسعار الباقات» (`admin_set_plan`: EGP multiple of 50 → `plans.usd` × the fixed 50 in `plan_quote`); every screen follows within 5 minutes. Yearly = 10 months. Launch offer: 1-month free trial from admin activation, the shop's FIRST paid month 50% off (`plans.discount_pct`, `plan_quote_for`), then normal price.
- Paying a plan: Vodafone Cash / InstaPay transfer to احلقلي numbers (`app_settings.pay_targets`, set in admin). Barber sends payer + reference (`plan_payment_sent`); admin confirms (`admin_confirm_payment` → `settle_invoice`). New quotes use a fixed 50 EGP per USD. Existing invoices retain the amount originally quoted.
- Phones stored Egyptian-local `01…` or E.164 `+…`; sign-in email is `<e164 digits>@phone.ehlaqly.app`.
- Home visits: address and phone are shared only with the chosen barber; chat only after choosing.
- Receipts (فواتير): the barber logs any customer (name/phone optional, source street/regular/app/phone/home). Shop book-keeping only, never counted on the plan. Report = receipts + finished bookings without a receipt.
- Push: `notify_user` writes `notifications`; `/api/push/flush` sends them to `push_subs` (pg_cron + pg_net call it every minute). Env: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
- Shop photos: bucket `shop-photos`, uploaded only through `/api/shop-photo` (owner check on the server).

## Database map (read before touching SQL)
Many functions are redefined in later migrations; **the last file that defines a function wins**. Find it with `node scripts/db-map.cjs NAME` (or `grep -l "function NAME(" supabase/migrations/*.sql | tail -1`) and copy THAT version into your new migration. The list below goes stale whenever a migration redefines a function: run `node scripts/db-map.cjs --check` and fix it in the same PR.
- Latest versions (as of 20261212000122; check with `node scripts/db-map.cjs --check`): `book` → `launch_booking_and_staff_guards`; `cancel`, `accept_request`, `requests_tick` → `appointments`; `shop_close_ticket`, `pos_sell` → `loyalty_default_on`; `shop_requests`, `shop_accepted` → `booking_calls_chat`; `shop_report` → `accounting`; `plan_quote` → `fixed_plan_prices`; `plan_order` → `review_fixes`; `plan_quote_for` → `launch_pricing`; `admin_set_verified` → `auto_approve_shops`; `my_shops` → `home_visits`; `shop_public`, `svc_offered` → `easy_barber_signup`; `nearby_shops`, `admin_reviews` → `admin_tools`; `admin_payment_history` → `transfer_receipts`; `barber_json`, `tickets_barber_guard` → `custom_services`; `is_shop_staff`, `is_shop_owner`, `admin_stats`, `admin_pending_shops` → `admin_delete_account`; `admin_shops` → `tier_desks`; `home_send`, `home_messages_list` → `app_store_safeguards` (the other `home_*` → `home_visits`).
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
- Test barber «محمد حامد»: `node scripts/seed-test-barber.cjs` (add) / `--remove`. Login in `.env.local` (`TEST_BARBER_*`).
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
- Phone check: the person SENDS a WhatsApp message with a 6-digit code to 201055380055; Meta webhook `/api/whatsapp/webhook` (signed with WHATSAPP_APP_SECRET) verifies it (`wa_checks`, `src/lib/server/wa-verify.ts`). Off until WHATSAPP_VERIFY_NUMBER/APP_SECRET/VERIFY_TOKEN/OTP_SECRET are in Railway; Meta developer account needs identity verification first. Steps: `docs/whatsapp-otp.md`. Until then sign-up works without a check.
- Google Places key invalid (needs Places API (New)). Social sign-in (Google/Apple/Facebook) off in Supabase. Paymob not connected. Support: WhatsApp +201141036287, ehlaqly.eg@gmail.com (src/lib/support.ts).
