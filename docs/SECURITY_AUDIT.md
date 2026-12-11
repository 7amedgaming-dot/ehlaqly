# Security audit: database functions, RLS and API routes

Date: 2026-12-01. Scope: requirement R27.1 (phase 15). Covers every migration up to `20261212000135`, the server routes in `src/app/api/*`, and the OWASP Top 10 (2021) and OWASP API Security Top 10 (2023).

## How it was checked

1. **Effective grants as on Supabase.** All migrations were loaded into PGlite with Supabase's default privileges (`alter default privileges … grant all on tables / functions to anon, authenticated`). Then the catalog was read: which functions and tables the browser roles can reach, which functions are `SECURITY DEFINER`, which policies exist.
   - 363 functions. 246 can be called from the browser (not counting trigger functions). The rest are revoked.
   - Every `SECURITY DEFINER` function sets `search_path`: none is missing it.
   - Every one of the 63 tables has RLS on. Only 20 policies exist, all `select` except `push_tokens` (own rows). Every write goes through a function.
2. **IDOR probe.** Two shops (A, B), a customer of shop A, and an unrelated customer. As the owner of shop B and as the unrelated customer, every browser-callable function was called with shop A's ids (shop, chair, ticket, booking group, receipt), each inside a rolled-back transaction. Every call that did not raise an error was read by hand.
3. **Privilege escalation.** Every place that writes `profiles.role`, `chairs.role`, `shops.owner_id` or a staff link was read.
4. **Race conditions.** Every function that touches money, numbering, coupons, referrals or capacity was checked for row locks (`for update`), advisory locks, unique indexes, or `on conflict`.
5. **Routes.** Each `src/app/api/*/route.ts` was read for: who is signed in, rate limit, what the database decides, and what is sent to other hosts.

The probe scripts are not in the repository. The findings below each have a test in `src/lib/db.billing.test.ts` or `src/lib/push-endpoint.test.ts`.

## Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| F-01 | Medium | **Server-side request forgery through push devices.** `push_subscribe` accepted any `https://` address as a push endpoint. `/api/push/flush` then sent a POST to that address from the server. Anyone signed in, also through «دخول سريع», could make the server call any host it can reach (for example `*.railway.internal` or a cloud metadata address) by booking and getting a notification. | **Fixed** in `20261212000139_security_audit_fixes`: only the browser push services are accepted (FCM, Mozilla, Apple, Windows), a table check refuses other rows, old rows are removed. `/api/push/flush` checks again before it sends (`src/lib/push-endpoint.ts`). |
| F-02 | Medium | **Shop owners' payment numbers readable by anyone.** The policy `pay_read` on `shop_pay_settings` was `using (true)`. Anyone with the public key could list every shop's Vodafone Cash number and InstaPay handle through `/rest/v1/shop_pay_settings`, also for hidden and deleted shops. No screen reads the table directly: the shop page shows only which methods exist (`shop_public`). | **Fixed** in the same migration: the shop's team, the platform admin, and a customer with an accepted booking at that shop. |
| F-03 | Medium (process) | **Admin: one role, no 2FA, no audit log** (S-06). Any account with `profiles.role = 'admin'` can do everything (delete accounts, change prices, confirm payments) with a password alone, and nothing records who did what. | Open at `9ae21de`. Shop audit triggers exist. Platform MFA and a privileged platform audit trail are still pending (R26.3–4). See `docs/PERMISSIONS_MATRIX.md`. |
| F-04 | Low | `sub_state`, `ticket_limit`, `shop_mode`, `shop_tier`, `shop_plan`-based answers are callable for any shop id. They show whether a shop is in trial or paying, and its tier. | Accepted: the shop page needs the mode, and the plan state is not personal data. Revisit if plan state becomes sensitive. |
| F-05 | Low | `push_subscribe` moves an existing endpoint to the caller (`on conflict (endpoint) do update set user_id = …`). Someone who knows another person's endpoint URL could take over that device's notifications. | Accepted: endpoint URLs are long random secrets that only the browser knows. |
| F-06 | Low | `shop_apply_referral` has no row lock. Two calls at the same moment both pass the "no code yet" check; the last one wins. | Accepted: the result is the same as one call; no reward is paid twice (`referral_rewarded_at`). |

No other finding. In particular:

- **IDOR:** none. Every shop-scoped function refuses an outsider (`require_staff`, `require_owner`, `staff_chair`, `my_ticket_locked`, `can_edit_barber`, `can_edit_custom`) or returns only the caller's own data (`shop_loyalty`, `favorite_set`, `referral_claim`). Public answers (`shop_state`, `shop_slots`, `shop_barbers`, `barber_public`, `shop_reviews`, `nearby_shops`) are the shop page and carry no phone numbers or customer names.
- **Privilege escalation:** `profiles.role` is written only by `shop_join_decide` (customer → barber, decided by the shop owner) and by hand in the database. No function lets a user set their own role, become admin, or link themselves to a chair without the owner's code and approval. `admin_delete_account` refuses admin accounts.
- **Race conditions:** booking (`book` locks the shop row), plan checkout (`for update` + `idempotency_key`), `settle_invoice` (locks, `on conflict`), POS sale and void (`for update`, `receipts_idem`, `receipts_ticket_live`), one pending invoice per shop (`invoices_one_pending`), one review per ticket (primary key), one referral per customer (primary key), coupon use (`coupon_pct_for` locks), one live booking per phone (`one_active_per_phone`, advisory lock). The OTP race (S-01) was fixed in #101.

## OWASP API Security Top 10 (2023)

| # | Risk | Where it stands |
|---|---|---|
| API1 | Broken object level authorization | Probe found none. All writes go through functions that check the shop or ticket. |
| API2 | Broken authentication | OTP race, rate limits and daily cap fixed (S-01 … S-03, #101, #106). Admin 2FA: F-03. |
| API3 | Broken object property level authorization | Column grants hide `shops.invite_code`, `chairs.profile_id` / `commission_pct`, `reviews.customer_id`, `tickets.phone`. F-02 fixed. |
| API4 | Unrestricted resource consumption | `rate_take` on sign-in, OTP, booking; guest booking limits; settings size cap (4 KB); 5 push devices per person; upload size and type checks (S-04, #102). |
| API5 | Broken function level authorization | Every `admin_*` function checks `is_admin()`; internal functions are revoked from `anon` / `authenticated`. One admin role: F-03. |
| API6 | Unrestricted access to sensitive business flows | One live booking per phone, guest limits, no-show pause, shop customer blocks. |
| API7 | Server-side request forgery | F-01 fixed. Other outgoing calls use fixed hosts (Supabase, Google Places, BeOn, Resend, FCM). |
| API8 | Security misconfiguration | HSTS, `X-Frame-Options`, CSP `frame-ancestors` (`next.config.ts`). `search_path` set on every `SECURITY DEFINER` function. |
| API9 | Improper inventory management | `node scripts/db-map.cjs` lists the live version of each function. 246 browser-callable functions; this audit is the inventory. |
| API10 | Unsafe consumption of APIs | Google data is fetched per view and not stored. Webhook (`/api/whatsapp/webhook`) checks its secret. |

## OWASP Top 10 (2021)

| # | Risk | Where it stands |
|---|---|---|
| A01 | Broken access control | RLS on every table, functions check permission. F-02, F-03. |
| A02 | Cryptographic failures | Supabase Auth handles passwords; HTTPS only (HSTS). OTP codes stored hashed. |
| A03 | Injection | SQL in functions uses parameters; dynamic SQL only on fixed names. React escapes output. |
| A04 | Insecure design | Business rules live in SQL. No staging environment yet (S-05, R27.8): the last item of the plan. |
| A05 | Security misconfiguration | See API8. |
| A06 | Vulnerable components | `npm audit` in CI is a follow-up (not part of this PR). |
| A07 | Identification and authentication failures | See API2. |
| A08 | Software and data integrity failures | Migrations ordered and checked in CI; Railway deploys only `main`. |
| A09 | Logging and monitoring failures | No platform audit log yet: F-03. |
| A10 | SSRF | F-01. |

## Settings the owner must check (nothing was switched on by this audit)

- Supabase → Authentication → Multi-Factor: TOTP must be **enabled** (it is on by default). Needed by the admin 2FA PR.
- Supabase → Authentication → Rate limits: keep the defaults or lower.
- Railway: no other change.

## Remaining security work (from the old safe-execution plan, 2026-12-01)

Still open; each one gets its own PR with a failing test first:
1. OTP concurrency and replay tests against isolated PostgreSQL (today's tests mock the database).
2. Every sign-in and account-recovery route: the same rate limits, no replay, no account enumeration (R27.4).
3. RLS, SECURITY DEFINER functions, grants and service-role API routes: a least-privilege test matrix.
4. Upload checks (signature, size, access), secrets exposure and `npm audit` in CI.
5. Branch protection and required checks on `main`.
6. Last, with the owner's accounts: an isolated Railway / Supabase staging, then a backup and restore drill there (S-05, R30.1).
Never copy live customer data into staging without a separately approved clean-up plan.


## Owner update — 2026-12-02

Sign-in, identity linking and the OAuth callback share the internal return-path validator with unit coverage. The registration draft stores only shop name and area in the current tab, keyed to the account, and is cleared after a successful submission. Review of the hosted Google tenant and the independent security regression remain open.

## Owner update — 2026-12-05 (R27.4)

Items 1–4 of the remaining work are done: OTP single use and compare-and-set and per-key rate limits run on Postgres; the least-privilege matrix (RLS, search_path, browser table and column grants, internal / trigger / admin functions) is a test on the real migrations, and migration `20261212000316_security_least_privilege.sql` closed what it found; migration `20261212000318_browser_grants_and_banner_links.sql` removes the table-level grants Supabase's default privileges gave anon / authenticated on every table (the test database now copies those defaults, so the matrix sees them), keeps the column grants, closes new tables by default and revokes every trigger function by name; uploads check owner, size and the file's own bytes; `npm audit` runs in CI. Item 5 (branch protection on `main`) is a GitHub setting for the owner. Item 6 (staging, backup drill) stays last.


## Release 2.0 baseline — 2026-12-07

- Verified the local dependency audit (zero reported vulnerabilities at the time of the check) and the isolated Vitest suite on actual repository migrations. The suite contains role and tenant isolation, RLS/grants, OTP replay, booking and POS idempotency, subscription and inventory checks. The production homepage returned HSTS, CSP with frame-ancestors none, X-Frame-Options DENY, Referrer-Policy and nosniff.
- Railway reports success for the same commit as GitHub main (8752303). Public HTML and health checks were read-only. Signed-in workflows, the current Supabase migration ledger, live provider and MFA settings, production session revocation and restore readiness were not independently verified. GitHub reports main unprotected; the branch rules endpoint returned 403 for this private repository.
- The updated decision 46 serves one local 81,320-byte Montserrat Arabic Bold WOFF2 for both scripts, replacing the 256,712-byte SemiBold TTF. This is the asset-size comparison, separate from JavaScript and request timing.

## Final review before launch — 2026-12-10 (decisions 74, 75)

Read-only checks on the live database and live site, at `main` after #315 (migrations up to 357 applied, none pending).

Database (queries as the owner role, nothing changed):
- Every table in `public` has RLS on. No view in `public`. Every SECURITY DEFINER function sets `search_path`.
- Table-level grants to `anon` / `authenticated` are only on reference tables (`eg_cities`, `eg_governorates`, `service_catalog`, `review_suggestions`) and own-row tables (`profiles`, `notifications`, `user_settings`, `push_tokens`), each behind an own-row policy (`profiles` also admin).
- 131 `admin*` functions: none executable by `anon`; every one checks admin rights in its body.
- 172 SECURITY DEFINER functions are executable by `anon`. Each one that writes was read: it signs in or checks rights through `my_ticket_locked`, `staff_chair`, `ensure_profile`, `require_*` or the function it calls. The only open writes are `faq_hit` (a counter on an active FAQ, capped) and `faq_miss` (3–200 characters, at most 300 a day). Kept: revoking `anon` would only change the error a signed-out caller sees.
- Storage: one bucket, `shop-photos` (public read, 2 MB, JPEG/WebP/PNG), no storage policies: uploads go only through `/api/shop-photo`.
- 79 foreign keys have no index. All are audit columns (`*_by`) or keys to small tables that are never deleted (`plans`, `coupons`, `service_catalog`). Kept: an index would slow writes on busy tables for no read gain. `pg_net` sits in `public` (Supabase installs it there; it cannot be moved).
- No large table is read mostly by sequential scans. Database size 52 MB.

Live API as a signed-out visitor (public anon key from the site's own JavaScript):
- `cancel` and `register_owner` → «لازم تسجل دخول الأول.»; `shop_finish` with an unknown chair → refused; `my_bookings` → `[]`.
- Reading `shops.invite_code`, `chairs.profile_id`, `reviews.customer_id`, `profiles`, `invoices`, `tickets`, `notifications` → 401 (no grant). `shops.name` → allowed, as intended.
- Routes: `/api/admin/delete-account`, `/api/shop-photo`, `/api/account/delete`, `/api/phone/link` → 401 without a session; `/api/paymob/webhook` → 404 (Paymob off). `/api/push/flush` answers anyone by design (it only delivers what is already queued, to its owner; the database calls it every minute). `/.env`, `/.env.local`, `/.git/config` and path tricks → 404.
- Headers on `/`: HSTS, CSP (`frame-ancestors 'none'`, `object-src 'none'`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`.

Performance: `/`, `/login`, `/bookings`, `/settings` answer in about 0.2 s (time to first byte, measured from the team's machine to Railway EU West). Home page JavaScript ≈ 365 KB compressed. `npm audit --omit=dev`: 0 vulnerabilities.

Not closed here:
- Branch protection on `main`: GitHub answers «Upgrade to GitHub Pro or make this repository public». Needs the owner's decision (paid plan). Until then, the rule stays a process rule: merge only green PRs.
- Admin 2FA: cancelled by the owner (2026-12-07).
- Staging and the backup restore drill stay the last item of the plan.

## Refactor audit follow-up — 2026-12-11

Migration 401 reduces app routine grants to explicit signatures. The browser-role catalog test and application suite cover the supported entry points. Read-only checks on both environments found that the provider-managed supabase_admin defaults cannot be changed from the app migration login. Existing app routines are owned by postgres. See [refactor PR 1](refactor.md#pr-1--security-close-function-grants-database).
