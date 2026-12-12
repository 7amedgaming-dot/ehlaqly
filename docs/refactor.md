# Refactor plan (from the 2026-12-11 audit)

> 2026-12-12 continuation checkpoint: [REFACTOR_RESUME_CHECKPOINT.md](REFACTOR_RESUME_CHECKPOINT.md). Part 6 merged and compatible app deployed, but live SQL verification is still blocked. Part 7 remains open and requires reconciliation against current main and fresh CI. No checklist item is closed by this documentation update.

The fixes from the read-only audit of `main` at `c490966`, split into 10 PRs. Error monitoring (Sentry / `instrumentation.ts`) is **left out on purpose**: the owner will do it later.

Rules for every PR here (AGENTS.md §2–3):
- A new branch from an up-to-date `origin/main`, one PR at a time, CI green, squash merge.
- Title starts with `security:`, `fix:`, `perf:`, `refactor:` or `chore:`. The body's first line names the phase it touches, if any.
- SQL changes go in a new migration (`node scripts/new-migration.cjs <name>`). Copy the live version of a function (`node scripts/db-map.cjs NAME`), and also grep for every overload: `db-map` shows only one version per name.
- Every fix gets a test (`src/lib/db.billing.test.ts` for SQL, next to the code otherwise). Ideally the test fails without the fix.
- Apply migrations only from an up-to-date `main` after the merge, then deploy on Railway.
- Update `HANDOFF.md` and tick the PR's box here in the same PR.

Status: ✅ done · ⬜ not started. "Live" means checked on the production database on 2026-12-11 with a read-only query.

---

## PR 1 ✅ `security:` close function grants (database)

The most urgent one: two holes are open on production now.

- [x] Revoke the old 9-argument `register_owner(text,text,text,text,double precision,double precision,text,text[],jsonb)` from `public, anon, authenticated`. It is live and executable by `anon` and `authenticated`, and it skips every check added in `20261212000332_register_owner_once.sql` (phone format, lat/lng range, name length, the 10-minute de-dupe lock). Body: `20261115000000_init.sql:676`. The 6-argument version calls it as definer, so it keeps working.
- [x] `alter default privileges in schema public revoke execute on functions from public, anon, authenticated` for both `postgres` and `supabase_admin` (live `pg_default_acl` still grants `X` to `anon` and `authenticated`). `20261212000318_browser_grants_and_banner_links.sql:52` closed only tables.
- [x] Before that revoke, list every function the browser really calls (`call('…')` / `.rpc('…')` in `src/`) and make sure each has an explicit `grant execute`. Anything else stays closed.
- [x] Revoke from `anon` (or guard with `shop_visible`): `sub_state(uuid)`, `ticket_limit(uuid)`, `plan_quote_for(...)`, `slot_taken(...)`. They leak any shop's subscription state, quota and load.
- [x] `faq_miss` (`20261212000349_help_bot_admin.sql:43`): add `rate_take()` per user / IP, or allow only `authenticated`.
- [x] Teach `scripts/db-map.cjs` to print every overload of a name, not only one.
- Done in `20261212005745_close_function_grants.sql`: 419 names the app calls keep exactly the roles they had, now as explicit grants; new functions start closed (global PUBLIC default + per-schema anon / authenticated, for `postgres` and `supabase_admin` when the migration may change them, else a warning). The four leaky functions close to both browser roles (the app never calls them). `faq_miss`: 10 an hour per user or first `X-Forwarded-For` hop.
- **Tests:** a DB test that lists every function `anon` can execute and compares it with an allow-list in the test file, so a new open function fails CI. A test that `anon` / `authenticated` can't run the 9-argument `register_owner`.

## PR 2 ✅ `fix:` duplicate reminders and small race fixes (database)

- [x] `cron.unschedule('ehlaqly-reminders')` and revoke / drop `reminders_tick()` (`20261121000000_shop_tools.sql:295`). It is still active live and sends a second reminder next to `booking_reminders_tick`, and it ignores the admin «التذكيرات» switch (`booking_comms_on`).
- [x] `requests_tick` (`20261212000400_booking_reminders_chat_arrival.sql:744`): send «المحل ما ردش» only `if found` after the `expired` update, so a booking accepted in the same moment doesn't get both messages.
- [x] Auto-accept inside `book()` (`20261212000321_bookings_pause.sql:34`): catch only `P0001`, not `when others`, so a real bug is not shown as «الباقة خلصت».
- [x] `shop_team_add` (`20261126000000_shop_growth.sql:196`) and the `chairs_plan_limits` trigger (`20261212000127:115`): lock the shop row (`for update`) before counting, so two parallel adds can't pass the chair limit.
- [x] `chairs` select policy `using (true)`: limit to `shop_visible(shop_id) or is_shop_staff(shop_id)`.
- Done in `20261212010408_reminders_and_races.sql`. Chairs are also readable by the admin (`is_admin()`), as before for admin screens.
- **Tests:** no reminder from the old job; expired request notifies only when it really expired; auto-accept surfaces a non-plan error; chair limit holds.

## PR 3 ✅ `perf:` indexes and RLS speed (database)

- [x] `create index tickets_customer on tickets (customer_id, requested_at desc)`. Today only the partial `tickets_customer_active` (`init.sql:130`) exists, so `my_bookings()` and `book()`'s active check scan the table while holding locks.
- [x] RLS: wrap `auth.uid()` / `is_admin()` / `is_shop_staff()` as `(select …)` in `tickets_read` (`init.sql:755`) and the `invoices`, `subscriptions`, `shop_usage`, `shop_pay_settings` policies, so they run once per query, not per row.
- [x] `nearby_shops` and `shops_search` (`20261212000358_location_system_v2.sql:446`, `:519`): split `everywhere or bbox` into a `UNION ALL` so the `shops_geo` index is used.
- [x] Missing FK indexes on hot columns: `chairs.ticket_id`, `chairs (shop_id, custom_role_id)`, `subscriptions.next_plan_invoice`, `subscriptions.temp_invoice`, `invoices.coupon`, `shops.city_id`, `shops.governorate`, `listings.city_id`.
- Done in `20261212010928_indexes_and_rls_speed.sql`. The per-row `is_shop_staff(shop_id)` / `is_shop_owner(shop_id)` became `shop_id in (select my_staff_shop_ids())` / `my_owned_shop_ids()` (worked out once per query); a test checks every user sees exactly the rows the old rules allowed.
- **Tests:** results of `my_bookings`, `nearby_shops`, `shops_search` unchanged; `EXPLAIN` checks only by hand on staging.

## PR 4 ✅ `fix:` push delivery and background jobs

- [x] `src/app/api/push/flush/route.ts:52`: don't mark a notification sent before sending. Keep `sent_at` null (or add `failed_at` + attempt count) when every device failed, so the next run retries; give up after N attempts.
- [x] Log every failed web push (status code and endpoint host, line 89) and every FCM `fail` (`src/lib/server/fcm.ts:59`, including the `fcm auth` error at line 37 and a bad `FIREBASE_SERVICE_ACCOUNT`).
- [x] Log the `error` of the selects at line 47; return a failure count in the response.
- [x] Rows older than 30 minutes (line 48): mark them as skipped instead of leaving them forever.
- [x] Require a `CRON_SECRET` header on `/api/push/flush`, compared with `timingSafeEqual`; pg_cron sends it from Vault. Add the variable to `.env.example` and Railway.
- [x] `src/lib/server/subscription-payment-mail.ts:214-233` and `src/lib/server/account-delete.ts:57-65`: `console.error` in every branch that now swallows an error; check the result of `finish_subscription_payment_email`.
- [x] Push-cron scheduling failure (`20261202000000_push_url_ehlaqly_com.sql:9`): raise, don't only `notice`.
- Done: migration `20261212011930_push_delivery_retry.sql` (`push_claim` / `push_finish`, `attempts` / `claimed_at` / `failed_at`, 5 tries, older than 30 minutes → failed), `src/lib/server/push-flush.ts` (logic, tested with fakes), route needs `x-cron-secret`. The browser «send now» call (`flushPush`) is gone: a statement trigger on `notifications` calls the site through pg_net with the Vault secret instead. **Before deploying:** Vault secret `cron_secret` and Railway `CRON_SECRET`, same value; without them push stops (401).
- **Tests:** route test with a fake web-push / FCM that fails → row not marked sent, error logged; missing / wrong secret → 401.

## PR 5 ✅ `fix:` failures shown as the wrong thing

- [x] Offline sales (`src/lib/offline-sales.ts:37`, `src/components/barber/Pos.tsx:151`): drop a queued sale only on a real business refusal (`P0001` with a hint). Keep it on `session_expired`, timeouts and 5xx (`pos_sell` is idempotent by `p_key`). Keep refused sales in a «محتاج مراجعة» list instead of deleting them.
- [x] `src/app/api/account/route.ts:46`: `phoneOwner(...).catch(() => null)` → return 503 on a DB error. Check `error` on the `terms_version` and `phone_verified` updates (lines 76-77).
- [x] `src/app/api/password/reset/route.ts:22-29`, `src/app/api/signin/route.ts:29,37`, `src/app/api/phone/link/route.ts:60-97`, `src/app/api/password/email/route.ts:38`: a failed lookup returns 503 + log, never «الكود غلط» / «الباسورد غلط».
- [x] Rate-limit selects (`src/lib/server/otp.ts:82,122`, `src/lib/server/mail.ts:52,57`): on `error` refuse (503) instead of letting the request through.
- [x] Fire-and-forget without `.catch`: `ShopTools.tsx:270` (`shop_expense_delete`), `RequestLog.tsx:222` (`shop_unblock_customer`).
- [x] Customer ticket page (`src/app/(customer)/r/[id]/page.tsx:88`) and bookings page (`bookings/page.tsx:132`): keep the last known queue on a failed refresh, don't show «قدامك 0».
- [x] The `.catch(() => {})` that hide data the user decides on: admin badges (`admin/page.tsx:101`), `AdminPayments.tsx:46`, `barber/page.tsx` 918 / 922 / 931 / 1366 / 1413, `Subscribe.tsx:58,64,72`: show «ماقدرناش نحمّل» instead of empty.
- [x] Paymob routes (`paymob/webhook/route.ts:18`, `paymob/checkout/route.ts:49`): log the error.
- Done (no migration). `AppError.pg` carries the Postgres code and `isRefusal()` (P0001) decides a refused sale; refused sales go to a «محتاج مراجعة» list on the device (`salesToReview`). P0001 with or without a hint counts as a refusal, since both are business rules. `src/lib/server/db-down.ts` is the one 503 answer.
- **Tests:** unit test for `flushSales` keeping a sale on `session_expired`; route tests for 503 on a DB failure in `account`, `signin`, `password/reset`.

## PR 6 ⬜ `security:` OTP and sign-in abuse

Needs the owner's yes on the country limit and the password length before merge.

- [ ] A global daily cap on paid codes (`allow('otp-global', 86400, N)`) in `src/app/api/otp/send/route.ts` / `issueCode` (`otp.ts:78`).
- [ ] Accept only `+20` numbers for codes at first (owner to confirm).
- [ ] `TRIES_PER_DAY` (`otp.ts:109`) counted per phone **and** IP, so a stranger can't lock a number out of sign-up and reset for a day.
- [ ] `checkMailCode` (`mail.ts:210`): the same 24-hour cap on tries per e-mail as phones.
- [ ] `clientIp` (`otp.ts:154`): test on Railway whether `X-Real-IP` is overwritten; if not, use the right-most hop Railway appends.
- [ ] Minimum password 8 characters (`account/route.ts:30`) and tighter Supabase Auth rate limits (owner, dashboard).
- [ ] `email-account/route.ts:56`: a repeated start doesn't overwrite the saved name / phone of someone else's unfinished sign-up.
- [ ] `booking-chat/image-url/route.ts:18,25` and `booking-chat/image/route.ts:29,38`: validate `group` as a UUID; return the message only for `P0001`.
- [ ] `shop-photo/route.ts:35`: refuse uploads for a deleted shop (`.is('deleted_at', null)`) and an inactive chair.
- [ ] `OTP_DEV_ECHO` (`otp.ts:24`): also require a localhost host; refuse to start in production without `OTP_SECRET` (`mail.ts:162` fallback).
- [ ] `auth_block_alias_signup` (`20261210000100_block_alias_signups.sql:18`): refuse alias e-mails unless the server key inserts them, whatever `mailer_autoconfirm` is (live it is `false`, so this is hardening).
- [ ] `next.config.ts:30`: a nonce `script-src` CSP in Report-Only first; HSTS `includeSubDomains`.
- **Tests:** OTP global cap, tries per phone + IP, mail daily cap, chat-image UUID check, deleted-shop upload refused.

## PR 7 ✅ (dead exports left) `chore:` lint and type safety

- [x] ESLint with `eslint-config-next` (flat config), a `lint` script and a CI step. Go through the 29 `eslint-disable` comments and remove the ones no longer needed; fix real `exhaustive-deps` hits.
- [x] `import 'server-only'` at the top of every file in `src/lib/server` (only `shop-link.ts` has it).
- [x] `ErrorCode` (`src/lib/errors.ts:8`): add the missing codes the app branches on (`shop_break`, `credit_limit`, `plan_feature`, `gmail_required`, `service_unpriced`, `location_unverified`); type `AppError.code` and `errorCode()` as `ErrorCode | null`.
- [x] A test that greps live `hint = '…'` codes in `supabase/migrations` and checks each is in `ErrorCode` (or an explicit ignore list).
- [x] One `TicketStatus` union and `LIVE` list in `src/lib/types.ts`; use it in the row types (`r/[id]/page.tsx:31`, `barber/page.tsx:95`, `bookings/page.tsx:16`, `ActiveBanner.tsx:10`, `AdminBookings.tsx:14`). `whoami()` role as `UserRole | null` (`sb.ts:40`).
- [ ] Remove the dead exports knip found (28 exports, 14 types), after checking tests don't use them.

- Done: `eslint.config.mjs` (eslint-config-next 16, flat), `npm run lint`, CI step, unused disable directives are errors (none left). The React Compiler rules of react-hooks v7 (set-state-in-effect, refs, purity, immutability, static-components, preserve-manual-memoization: ~150 hits) are warnings until PR 10 splits the screens. Real errors fixed: a hook after early returns in `Accounts.tsx`, `<a href="/">` in `error.tsx`. Two `exhaustive-deps` hits left on purpose (the MFA enrolment and the camera scanner would restart on a language change). `server-only` in all 16 server modules (vitest aliases it to a stub). `ErrorCode` covers every live hint (26 added), test greps the migrations. `TicketStatus` / `LIVE` in `types.ts`. Dead exports not done (needs knip).

## PR 8 ⬜ `refactor:` providers and typed database calls

- [ ] Break the only circular import, `src/lib/session.tsx` ↔ `src/components/PrefsProvider.tsx`: move the prefs context and `useT` to `src/lib` (e.g. `src/lib/prefs-context.tsx`), keep a re-export in the component for one PR, then switch the 131 importers.
- [ ] `useMemo` the context values (`session.tsx:131`, `PrefsProvider.tsx:60`); move the `usePathname` check into a small child gate so navigation doesn't re-render every consumer. Optionally `t` in its own context.
- [ ] Generate Supabase types (`supabase gen types typescript` → `src/lib/database.types.ts`), `createClient<Database>`, and type `call()` (`sb.ts:25`) by function name and arguments. CI step that fails when the generated file is stale.

## PR 9 ⬜ `perf:` bundle, first paint and requests

- [ ] English dictionary (`src/lib/i18n.ts:7`, ~90 KB gzip on every page): `import('./i18n-en')` only when the language is English.
- [ ] `AppProvider` boot spinner (`session.tsx:120`): render the public pages (`/`, `/login`, `/about`, …) with a null session like `/s/` and `/area/`, so the HTML has content.
- [ ] `barber/page.tsx:14-58`: `next/dynamic` for `Accounts`, `Reports`, `Invoices`, `Debts`, `SheetImport`, `Catalog`, `ShopEditor`; keep small helpers in their own modules.
- [ ] Barber start (`barber/page.tsx:120`): read `is_anonymous` from the session instead of `getUser()`; `Promise.all` the follow-up calls.
- [ ] One `desk_boot(p_shop)` RPC for the ~14 desk requests (`barber/page.tsx:846-933`); drop `tab` / `identity` from those effect deps.
- [ ] Shop page (`LiveShop.tsx:139`): fetch the public parts on the server in `s/[slug]/page.tsx` (or one `shop_page` RPC).
- [ ] N+1 saves: one batch RPC with a jsonb array for `Catalog.tsx:128` and `ShopEditor.tsx:82` (atomic too).
- [ ] Polling with no visibility check (`SupportSessionBanner` in `barber/page.tsx:1434`, `LiveShop.tsx:129`): use `usePoll`. Share one realtime channel between `useDesk` and `useBookingChatBadges`.

## PR 10 ⬜ `refactor:` split the big screens and cover the routes

- [ ] `src/app/barber/page.tsx` (1,445 lines): split `Desk` into a `DeskProvider` (state, actions) and one component per tab.
- [ ] Move data access out of the largest components into hooks under `src/lib`: `Accounts.tsx` (41 calls), `barber/page.tsx` (33), `ShopTools.tsx` (22), `Catalog.tsx` (18), `AdminDashboard.tsx` (16).
- [ ] `Accounts.tsx` (908), `LiveShop.tsx` (736), `AdminDashboard.tsx` (678): split by section.
- [ ] Route tests for the risky routes with none today: `account`, `signin`, `password/reset`, `shop-photo`, `admin/purge-shop`, `admin/delete-account` (`push/flush` is covered in PR 4).
- No behaviour change: the e2e suite must pass unchanged.

---

## Not in this plan

- Error monitoring (Sentry / `onRequestError`): later, owner's choice.
- Checks that need a run: load test for the booking and queue races, Railway's `X-Real-IP` behaviour (PR 6 checks it), live storage bucket policies, Supabase Auth rate limits in the dashboard.
