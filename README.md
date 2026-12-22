# Ehlaqly (احلقلي)

[Ehlaqly 2.0 execution plan](docs/archive/plan.md)

> **[النسخة العربية ← README.ar.md](README.ar.md)**
>
> **Working with an AI agent?** It must read [`AGENTS.md`](AGENTS.md) first.

**Book your turn at the barber without waiting.** Customers see nearby barbers with prices, photos and free chairs, and book now, for a time slot. Shops get a desk on phone or computer with requests, the queue, a cashier, invoices and reports.

- **Site:** https://ehlaqly.com
- **Android app:** https://ehlaqly.com/app (APK), or Google Play package `com.ehlaqly.app`
- **Customers never pay Ehlaqly.** Shops pay a monthly plan.
- **Status:** in development, not launched (November 2026). ehlaqly.com is deployed for testing; the accounts and shops in the database belong to the team and testers. It is being built to go to production and be sold, so every change is made to production standards. Work follows the owner's master plan (`docs/MASTER_REQUIREMENTS.md`); the feature freeze was lifted for it. The script test data (see [Running locally](#running-locally)) may be in the database too; it is removed before launch.

---

## Contents
1. [What each role can do](#what-each-role-can-do)
2. [Plans and prices](#plans-and-prices)
3. [Stack](#stack)
4. [Architecture: how a request travels](#architecture-how-a-request-travels)
5. [Code map](#code-map)
6. [Running locally](#running-locally)
7. [Database and migrations](#database-and-migrations)
8. [Adding a feature, step by step](#adding-a-feature-step-by-step)
9. [Tests and CI](#tests-and-ci)
10. [Deploying (Railway)](#deploying-railway)
11. [Security](#security)
12. [Environment variables](#environment-variables)
13. [Other docs](#other-docs)
14. [✅ What's next (checklist)](#-whats-next-checklist)

---

## What each role can do

### 👤 Customer
| Screen | What they see / do |
|---|---|
| **Home** | Current booking, "book like last time", loyalty card, nearby barbers |
| **Explore** | Barbers around them (location or chosen area). Filters: nearest, free chair now, top rated, cheapest |
| **Shop page** (`/s/<slug>`) | Photos, prices, hours, barbers, reviews. **Booking:** now (queue) or a time slot (half-hour slots, up to two weeks ahead), up to 5 people each with their own services, optional barber and haircut style |
| **Barber page** (`/b/<id>`) | One barber's profile and "book with …" |
| **My bookings** and status (`/r/<id>`) | Live status of each booking (pending, confirmed, in queue, your turn…), cancel, book again |
| **My account** | Profile, favorites, loyalty and devices. Settings and help also link to notification preferences, privacy, and account deletion. |

- After a visit: **rate it** (stars and a comment).
- **Deleting the account:** customers delete it right away at `/delete-account`. Shops keep their records (finished bookings, invoices) without the name or phone; reviews stay as «زبون».
- Barbers not on Ehlaqly yet appear from the map, with booking turned off.

### ✂️ Barber and shop owner (`/barber`)
**Bottom bar:** Home · Requests · Sell · Queue · More (the simple tier: Requests · Numbers · Shop)

| Screen | Shop owner | Worker barber (joined with the invite code) |
|---|---|---|
| **Home** | Today: sales, bookings, waiting, free slots, low stock, bookings without an invoice | Same, plus **check in / check out** |
| **Requests** | Accept or reject (with the customer's history), done, no-show, auto-accept switch | Same, without changing auto-accept |
| **Sell (cashier)** | Cart of services, products, drinks and custom items; discount, payment method, invoice, WhatsApp share. A booking is charged **at the price it was booked at** | Same |
| **Queue** | Chairs and the queue | Same |
| **More → Account** | Profile, shop, plan, devices, settings, and help | Personal profile and devices, settings, and help |
| **More → Reports** | Sales, **expenses and profit** | Sales only |
| **More → Invoices** | Search, print, **void** (invoices are never deleted) | Void today's only |
| **More → Customers** | The shop's private customer book and notes | Same |
| **More → Services / Products / Drinks** | Prices, on/off, photos, stock | Read only |
| **Shop settings** | Plan and payment, offers and loyalty, team and commissions, reviews and replies, QR and queue screen (`/screen/<slug>`), shop details | My profile, reviews, QR |

- **3 tiers:** "simple shop" (requests on the phone), "system shop" (chairs and an automatic queue), "big shop" (no monthly limit).
- **Barbers can't delete their own account.** They send a request, and the management deletes it from the dashboard (see below).

### 🛠️ Management (`/admin`)
- **Numbers:** customers, bookings, accept rate, no-shows, by day and by area.
- **Shops waiting for activation:** activate (starts the free period), set the location.
- **All shops:** state, plan, rating, the "verified" badge, "show everywhere".
- **Plan payments:** Ehlaqly's payment numbers, confirm or reject payments, payment history.
- **Reviews:** hide abusive or fake ones.
- **Deleting a barber or shop owner account:** search by name or phone, see what it touches, confirm. Their shops close for good (hidden, live bookings cancelled and each customer told, an unpaid plan invoice voided, paid invoices and cashier invoices kept), their barbers are unlinked and told, chairs in other shops are unlinked and those owners told, personal data is wiped and the login is disabled (`admin_delete_account` + `/api/admin/delete-account`).
- **Barbers on the map:** add barbers not on Ehlaqly yet, handle "this is my shop" claims.

---

## Plans and prices
> ⚠️ **The only source of prices is the `plans` table in the database.** EGP price = `plans.usd` × 50 (the 50 lives in the `plan_quote` function). Every screen reads `plans_public` and refreshes within 5 minutes. **Never write a price in the code.** To change one: **admin dashboard → «أسعار الباقات»** (monthly price in EGP, a multiple of 50; monthly customer limit; first-paid-month discount). Existing invoices keep their amount. The same in SQL, if ever needed:
> ```sql
> select admin_set_plan('start', 600, 500, 50);   -- as the admin: 600 EGP, 500 customers, 50% off the first paid month
> ```

| Plan | Tier | Ehlaqly customers per month | Current price |
|---|---|---|---|
| Simple shop (`start`) | 3 | 500 | 500 EGP / month |
| System shop (`pro`) | 2 | 2,000 | 1,000 EGP / month |
| Big shop (`chain`) | 1 | unlimited | 5,000 EGP / month |

- **Offers:** shops registered by 30 Dec 2026 are free until 1 Feb 2027. From 31 Dec: 7 free days, first paid month at 50% off the original price, then the normal price. System Only: 7 free days, no discount. Once per owner.
- **Yearly** costs 10 months.
- **Payment:** Vodafone Cash or InstaPay to Ehlaqly's numbers; the shop sends the reference and the management confirms.
- **What counts toward the plan:** every person in an Ehlaqly booking, once accepted. Cashier invoices don't count.

---

## Stack
| Layer | Tool | Why |
|---|---|---|
| UI | **Next.js 16** (App Router), **React 19**, **TypeScript** | Pages and screens; TypeScript catches mistakes before the code runs |
| Styling | **Tailwind 4** and one file, `src/app/globals.css` | Colours and dark mode |
| Database | **Supabase**: Postgres 17 (Frankfurt), Auth, Storage, Realtime, pg_cron | **All business rules** live here (about 190 SQL functions) |
| Hosting | **Railway** at `ehlaqly.com` | Deploy after every merge to `main` (press Deploy in Railway) |
| E-mail | **Resend** | Railway blocks SMTP ports |
| Mobile | PWA, and an Android app (Capacitor) that opens the site | Every deploy reaches the app |
| Notifications | Web Push (VAPID), Firebase for Android (optional) | |
| Tests | **Vitest** + **PGlite** (a full Postgres in memory) | Tests run the real SQL without touching the real database |

---

## Architecture: how a request travels

```
Browser / app (React, TypeScript)
   │  1) call('book', {...})   with the public (anon) key + the user's login token
   ▼
Supabase Postgres
   │  2) the "book" function (SECURITY DEFINER) checks: who are you? is the shop open? the plan? a free chair?
   │  3) it writes the rows and records a notification in the notifications table
   ▲
   │  4) pg_cron every minute: the queue, reminders, and a call to /api/push/flush
Next.js API routes on Railway (TypeScript, with the secret server key)
   └─ only what needs a secret: creating accounts, codes, push, photo upload, Google, account deletion
```

**The 4 things to understand first:**
1. **The business logic is in SQL, not TypeScript.** Booking, accepting, the queue, plans, the cashier, reports and permissions are all functions in `supabase/migrations/`. The UI only displays, and calls them with `call('function_name', args)` from `src/lib/sb.ts`.
2. **The database is what protects the data.** Every table has RLS, and writes go only through functions that check the caller (`require_user`, `require_staff`, `require_owner`, `is_admin`). Tampering with the browser can't do anything the user isn't allowed to.
3. **No two customers get the same turn.** Booking and the cashier lock the shop row (`select … for update`) inside a transaction.
4. **The device remembers two things only** (`src/lib/session.tsx`): who is signed in (a mirror of the Supabase session, never trusted for data) and the customer's chosen area.

---

## Code map
```
supabase/migrations/     tables and every rule, in order. Never edit an applied file; add a new one
scripts/
  db-migrate.cjs         applies new migrations (from main only)
  new-migration.cjs      creates a new migration file with the right timestamp
  seed-dev.cjs           staging-only test data
src/app/
  (customer)/            customer screens: explore · s/[slug] · b/[id] · bookings · r/[id] · visit · account
  barber/                the whole shop desk
  admin/                 the management dashboard
  barbers/ · terms/      the barbers' page with prices, and the terms (prices from the database)
  api/                   the server: account (+ delete) · admin/delete-account · otp · password · push/flush · shop-photo · nearby · place · whatsapp …
  screen/[slug]/         the queue screen for the shop's TV
  login/ · auth/         sign-in, sign-in callback, password reset
  privacy/ · delete-account/   required by Google Play
src/components/          screens: LiveShop (shop page and booking) · NearbyBarbers · Admin* · barber/* (Pos, Dashboard, Catalog, Invoice …)
src/lib/
  sb.ts                  the Supabase client and call()
  session.tsx            who is signed in + the area (on the device)
  plans.ts               plan types and wording (prices come from the database)
  catalog.ts             base services, haircut styles, plan wording
  server/                server-only code: otp.ts (rate limits, client IP), mail.ts, plans.ts, fcm.ts
public/                  sw.js · icons · ehlaqly.apk · .well-known/assetlinks.json
android-app/             the Android app (Capacitor), built by GitHub Actions
docs/                    Railway, WhatsApp, Google Play, Supabase, the master plan
```

---

## Running locally
On Windows (Git Bash):
```bash
export PATH="/c/Program Files/nodejs:$PATH"   # if Node isn't on the PATH
npm install
npx tsc --noEmit -p .                         # type-check
npx vitest run                                # all tests
NEXT_TELEMETRY_DISABLED=1 npx next build
npx next start -p 3100                        # http://localhost:3100
```
- **Windows:** if `git clone` fails with `Filename too long`, run `git config --global core.longpaths true` first.
- **`.env.local`:** copy `.env.example` and fill it in. Secrets come from the project owner and are never sent in chat.
- **Test data:** `node scripts/seed-dev.cjs --staging` in a dedicated staging checkout adds two shops («Hamed (test)», «Maher (test)»), an admin (`admin@ehlaqly.test`), barbers, customers on `0159999xxxx`, bookings and a pending payment, all through the real database rules, then prints a report. The password is `SEED_DEV_PASSWORD` in `.env.local`. **Preserve existing fixtures.**
- **WhatsApp codes locally:** `OTP_DEV_ECHO=1` returns the code in the response instead of sending it (ignored on Railway).
- **Before rebuilding:** stop any old `next start`, or pages fail with `ChunkLoadError`.

---

## Database and migrations
- **Every change to tables or rules = a new file** in `supabase/migrations/`, created with `node scripts/new-migration.cjs <name>`. It picks a `YYYYMMDDHHMMSS` timestamp that sorts **after every existing file** (older files carry future dates, so the current time alone isn't enough).
- **Errors the app reacts to carry a stable code:** `raise exception '<Arabic>' using errcode = 'P0001', hint = '<snake_case_code>'`; the UI branches on `errorCode(e)` (`src/lib/errors.ts`), never on the Arabic text.
- **Never edit an applied file.** To change a function, add a new file with the full `create or replace function …`.
- **Applying to the real database:**
  - `node scripts/db-migrate.cjs` (needs `POSTGRES_URL_NON_POOLING`). **It refuses to run unless on an up-to-date `main`**, so nothing from an unmerged branch reaches the database.
  - Or **Supabase → SQL Editor**: paste the file between `begin;` and `commit;`, and add at the end `insert into public._migrations(name) values ('file_name.sql');`.
- `node scripts/db-migrate.cjs --check` shows what is applied and what is pending (read-only).
- **CI fails** on two files with the same timestamp, and on a PR whose new migration sorts before the latest one on `main` (`scripts/migration-order.cjs`). `db-migrate.cjs` also refuses to apply a file that sorts before one already applied.
- **Main tables:** `shops`, `chairs`, `shop_services`, `tickets` (one per person in a booking), `plans`, `subscriptions`, `invoices`, `receipts` (cashier invoices), `shop_items` (products and drinks), `shop_customers`, `reviews`, `notifications`, `home_requests`.
- **Scheduled jobs (pg_cron):** every minute the queue, requests, reminders and push; every hour "time for a haircut?", subscriptions, and rate-limit cleanup; every night `housekeeping()` deletes day-old verification codes and notifications older than 90 days.

---

## Adding a feature, step by step
Example: "a shop can close bookings on a given day".

1. **A GitHub issue** describing the problem and what's wanted.
2. **A new branch** from an up-to-date `main` (never commit to `main` itself): `git fetch && git switch -c feat/day-off origin/main`.
3. **Database first:** a new migration with the table or column, and the function that does the work and checks permission (`perform require_owner(p_shop);`). Errors in Arabic: `raise exception '…' using errcode = 'P0001';`.
4. **A test** in `src/lib/db.billing.test.ts`: the allowed case, and the case that must be refused (someone who isn't the owner, for example).
5. **The UI** calls the function with `call('its_name', {...})`. **No business rules in TypeScript.**
6. **Checks:** `npx tsc --noEmit -p .`, `npx vitest run`, `npx next build`.
7. **A pull request** that closes the issue (`Closes #number`). Wait for CI to be green, then merge.
8. **Railway** asks "Deploy this commit?": approve, and watch it reach ACTIVE.
9. **Apply the migration** to the database (see above). ⚠️ Forget this and the new code calls a function that doesn't exist.

> **Working with AI:** have it read `CLAUDE.md` first, and always ask it to write the test, run the 3 checks, and show you the diff before merging.

---

## Tests and CI
- **About 280 tests** (279 on 2026-11-30). Database tests run **every real migration** on PGlite (except `cron_and_lock`) and exercise the rules the way users do: `as(user)`, then `select function(...)`.
- **GitHub Actions** (`.github/workflows/ci.yml`): type-check, tests and build on every push and PR; the browser tests (e2e) run as a second job beside them, and the `check` job passes only when both do.
- **Rule:** every new rule or bug fix gets a test, ideally one you've seen **fail without the fix**.

---

## Deploying (Railway)
- **Railway project** `resourceful-charisma`, service `ehlaqly` (EU West), domain `ehlaqly.com` (DNS at Hostinger). Details in [`docs/railway.md`](docs/railway.md).
- **Every merge to `main` needs a deploy click.** After a merge Railway builds only when someone presses **Deploy** in the Railway dashboard (it asks «Deploy this commit from an external contributor?»); if it then sits on «Waiting for CI» after GitHub CI is green, press Ctrl+K → «Deploy latest commit».
- ⚠️ **Railway deploys even when CI fails.** Only merge green PRs.
- **The Android app** opens the same site, so every deploy reaches it. **Don't build a new APK** without the original signing key ([`docs/android-app.md`](docs/android-app.md)).

---

## Security
- **RLS** on every table; writes only through functions that check permission.
- **Column grants:** the browser reads only chosen columns of `shops` (not `invite_code`), `chairs` and `reviews`.
- **Rate limits** (`allow()` in `src/lib/server/otp.ts`):
  - on sign-up, codes, password resets, photo uploads and Google calls
  - **if the database is down, the request is refused** (on purpose)
  - the client IP comes from `X-Real-IP`, which the browser can't fake
- **Secrets:**
  - only in `.env.local` and Railway variables
  - **never** in browser code or in a `NEXT_PUBLIC_` variable
  - **never** in chat or in git
- `npm audit --omit=dev`: 0 vulnerabilities (November 2026).

---

## Environment variables
**The full, commented list is in [`.env.example`](.env.example).** The main ones:

| Name | Where | What for |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser + server | Supabase connection (public on purpose) |
| `SUPABASE_SERVICE_ROLE_KEY` | **server only, secret** | accounts, push, photos, account deletion, scripts |
| `POSTGRES_URL_NON_POOLING` | your machine only | `db-migrate.cjs` |
| `RESEND_API_KEY` | server only | e-mails |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | browser / server | phone notifications |
| `PHONE_CHECK`, `BEON_*`, `OTP_SECRET` | server only | phone check: a WhatsApp code sent by BeOn (live), or SMS / Meta ([`docs/auth-methods.md`](docs/auth-methods.md)) |
| `WHATSAPP_*` | server only | the Meta WhatsApp modes, not in use ([`docs/whatsapp-otp.md`](docs/whatsapp-otp.md)) |
| `GOOGLE_MAPS_API_KEY` | server only | Google photos and ratings (off for now) |

---

## Other docs

- [`CLAUDE.md`](CLAUDE.md): short rules for anyone (or any AI) working on the project.
- [`docs/railway.md`](docs/railway.md): hosting, domain and e-mail.
- [`docs/auth-methods.md`](docs/auth-methods.md): sign-up, sign-in, the phone check (BeOn) and account recovery.
- [`HANDOFF.md`](HANDOFF.md): where the work stands now and the next step.
- [`docs/whatsapp-otp.md`](docs/whatsapp-otp.md): the Meta WhatsApp check (in the code, not in use).
- [`docs/android-app.md`](docs/android-app.md), [`docs/google-play.md`](docs/google-play.md): the app and Google Play.

---

## ✅ What's next (checklist)

### Before launch (must)
- [x] **Remove the old hand-made test data.** Done 2026-11-23: 7 shops and 12 accounts deleted after review (a JSON snapshot was kept outside git). 7 test shops (e.g. «محل تيست», «صالون احلقلي التجريبي») and about 14 accounts made by hand during development, including the `0000` demo account. **Review the list first: keep the team's real accounts** (the real admin, the owners).
- [ ] **Review test data with the owner.** No cleanup without specific approval and a backup. Never seed production.
- [ ] **WhatsApp phone check:** switched on with BeOn (`PHONE_CHECK=beon`; the live site asks for a code). Left open until a real code is confirmed arriving on a phone and `docs/auth-methods.md` matches. Without it, anyone can sign up with a number that isn't theirs.
- [ ] **Error monitoring:** Sentry is live (R27.9, org `ehlaqly`, project `ehlaqly-web`). Cron alert: monitor `database-cron` (push flush every minute).
- [x] **Deploy only after CI passes:** Railway Wait for CI is enabled. The #197 release waited on main CI before building.
- [ ] **Protect `main`:** no direct pushes, merges through green PRs only (needs the repo owner).

### Management dashboard
- [x] **Delete a barber or owner account from the dashboard**, handling the shop, its bookings and invoices. (Barbers can't delete their own account.) (#50)
- [x] **Edit plan prices from the dashboard** instead of SQL. (#39)

### Technical
- [x] **Scheduled cleanup:** old verification codes and old notifications, nightly `housekeeping()` on pg_cron. (#39)
- [ ] **A booking event log** (`ticket_events`): who changed a status and when, for debugging.
- [x] **Stable error codes** from the database instead of matching Arabic messages. (#39)
- [ ] **The APK out of git** (Google Play link or Supabase Storage).
- [x] **Upgrade to Next.js 16** (then drop the `postcss` override). (#40)

### Money and growth

> The master plan decides these (`docs/MASTER_REQUIREMENTS.md`): payments stay manual (no Paymob).

- [ ] ~~**Online payments** (Paymob)~~: not in the master plan; payments stay manual.
- [ ] **A Google Places key** with a monthly spending cap.
- [ ] **iPhone** (Capacitor on the same code).
- [ ] **Commercial registration and tax card** (needed for Paymob and a company Google Play account).

### Last, after everything else (owner's decision, 2026-12-02)
- [ ] **A staging environment:** a Railway staging service and a separate Supabase project with test data only.
- [ ] **Database backups** with a tested restore (e.g. Supabase Pro point-in-time restore), and the rollback plan.
