# Refactor plan (from the 2026-12-11 audit)

> 2026-12-12 night — **Refactor closed.** All ten parts are done on main except two items that are not code: Supabase Auth rate limits (part 6) need someone with access to project gpqklmywdycqwcrxexgv to review them in the dashboard (this account gets «You do not have access»), and the nonce CSP (part 6) is deferred on purpose: Next.js puts a nonce only on per-request pages, so every static page would turn dynamic (slower, costlier); the current CSP keeps frame-ancestors, base-uri, object-src and form-action closed. Revisit if the site ever shows user-written HTML. Last PRs: #377 desk_boot + batch service saves (migration 20261212201337, applied to production), #378 desk shop tab and account menu, #379 team / expenses hooks, #380 e2e as its own CI job (CI ~5 → ~3 min, required check still named check), #381 services and booking data out of Catalog / LiveShop, #383 call() results from the schema + CI test that database.types.ts matches the migrations. Production on Railway runs main 9b27fb5 (#369, includes all of the above), /api/health 200; the Railway GitHub link works again.

> 2026-12-12 — PR 7 integration candidate: reconciled original single-commit lint/type-safety delta from e082cd4 against current main 891370f using exact original blob identity for unchanged base files and contextual edits for changed files. Kept new OTP/mail/db-down code and existing pgHint/offline sale semantics; added two error classification regression tests. No migration or production change. Merge commit retains both parent histories. Knip cleanup, fresh CI and all required tests are still pending; do not mark part 7 done or merge until verified. Part 6 follow-up IP/Auth/CSP/advisor review remains open; do not repeat applied SQL.

> 2026-12-12 — Part 6 database rollout: Supabase connected. Applied the two already-merged auth migrations to production in order (20261212013344_alias_signup_server_only.sql, 20261212104103_restore_alias_signup_trigger.sql); staging repair had already been applied. Before production: Railway SUCCESS c529bb6 in both environments, compatible server registration route checked, encrypted backup artifact ehlaqly-20261211-1531 present and unexpired (run 48814366815; latest artifact checked, prior restore drill documented). Staging rollback-only SQL regression passed: alias with forged user_metadata denied (42501), alias with server app_metadata accepted, ordinary email accepted; zero residual synthetic users. Production read-only catalog check: 209/209 repository migration filenames present, no missing/extra, exactly one enabled deferred block_alias_signup trigger bound to auth_block_alias_signup(), server mark present, anon/authenticated EXECUTE denied. Staging: all 209 repo files present plus one historical unmatched ledger entry 20261212000357_booking_reminders_chat_arrival.sql; no missing files, trigger and grants verified. Do not delete that historical entry without reconciliation. Security advisors returned warnings (staging 5, production 31) and info (one each); none in returned results named this function; separate review remains. No production signup or customer data tests performed. Part 6 SQL gate verified, but live proxy/IP behavior, Auth dashboard limits and nonce CSP decision remain; do not mark entire part 6 verified. Part 7 #341 remains open and unmergeable on previous head; reconcile with main and rerun CI.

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
- Done: migration `20261212011930_push_delivery_retry.sql` (`push_claim` / `push_finish`, `attempts` / `claimed_at` / `failed_at`, 5 tries, older than 30 minutes → failed), `src/lib/server/push-flush.ts` (logic, tested with fakes), route needs `x-cron-secret`. The browser «send now» call (`flushPush`) is gone: a statement trigger on `notifications` calls the site through pg_net with the Vault secret instead. Before deploying, configure the same value as Vault `cron_secret` and Railway `CRON_SECRET` in each environment. Vault `push_flush_url` selects its own app. The scheduler skips requests with missing configuration or an unapproved URL.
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

## PR 6 🟡 `security:` OTP and sign-in abuse

The owner approved the +20 country limit and the 8-character minimum for new passwords. Existing passwords still work at sign-in.

Rollout evidence and the current restart point are in [the continuation prompt](./REFACTOR_HANDOFF.md). Staging had the alias function and its migration record but lacked the deferred auth trigger. Migration `20261212104103_restore_alias_signup_trigger.sql` restores the trigger when absent.

- [x] A global daily cap on paid codes (`allow('otp-global', 86400, N)`) in `src/app/api/otp/send/route.ts` / `issueCode` (`otp.ts:78`).
- [x] Accept only `+20` numbers for codes by default.
- [x] `TRIES_PER_DAY` (`otp.ts:109`) counted per phone **and** IP, so a stranger can't lock a number out of sign-up and reset for a day.
- [x] `checkMailCode` (`mail.ts:210`): the same 24-hour cap on tries per e-mail as phones.
- [x] `clientIp` validates Railway's documented `X-Real-IP` header and uses the last hop as a fallback. Unit tests cover both paths. Live proxy verification is pending.
- [x] Minimum of 8 characters for newly set passwords (`account/route.ts`).
- [ ] Review Supabase Auth rate limits in the dashboard. (Not code: needs dashboard access to the project; open after the refactor closed.)
- [x] `email-account/route.ts:56`: a repeated start doesn't overwrite the saved name / phone of someone else's unfinished sign-up.
- [x] `booking-chat/image-url/route.ts:18,25` and `booking-chat/image/route.ts:29,38`: validate `group` as a UUID; return the message only for `P0001`.
- [x] `shop-photo/route.ts:35`: refuse uploads for a deleted shop (`.is('deleted_at', null)`) and an inactive chair.
- [x] `OTP_DEV_ECHO` (`otp.ts:24`): also require a localhost host; refuse to start in production without `OTP_SECRET` (`mail.ts:162` fallback).
- [x] `auth_block_alias_signup` (`20261210000100_block_alias_signups.sql:18`): refuse alias e-mails unless the server key inserts them, whatever `mailer_autoconfirm` is (live it is `false`, so this is hardening).
- [ ] `next.config.ts:30`: a nonce `script-src` CSP in Report-Only first; HSTS `includeSubDomains`. (HSTS done. The nonce CSP is not: Next.js puts a nonce only on pages rendered per request, so every static page would turn dynamic, slower and costlier. Owner's call.) Deferred 2026-12-12: kept as is, see the note at the top.
- Built with the defaults: codes to `+20` only (`OTP_COUNTRIES`), 500 paid codes a day (`OTP_GLOBAL_DAILY`), new passwords 8+ (sign-in still accepts older shorter ones). Tries: 3 a day per phone + IP, 20 per phone over every IP. Mail codes need `OTP_SECRET` on a real host. Alias sign-ups need `app_metadata.made_by = ehlaqly-server` (deploy the app before applying `20261212013344`). Inactive chair = `off_reason = out_of_service`.
- **Tests:** OTP global cap, tries per phone + IP, mail daily cap, chat-image UUID check, deleted-shop upload refused.

## PR 7 ✅ `chore:` lint and type safety (#341, merged a6f7e35; dead exports in `chore/knip-dead-exports`)

- [x] ESLint with `eslint-config-next` (flat config), a `lint` script and a CI step. Go through the 29 `eslint-disable` comments and remove the ones no longer needed; fix real `exhaustive-deps` hits.
- [x] `import 'server-only'` at the top of every file in `src/lib/server` (only `shop-link.ts` has it).
- [x] `ErrorCode` (`src/lib/errors.ts:8`): add the missing codes the app branches on (`shop_break`, `credit_limit`, `plan_feature`, `gmail_required`, `service_unpriced`, `location_unverified`); type `AppError.code` and `errorCode()` as `ErrorCode | null`.
- [x] A test that greps live `hint = '…'` codes in `supabase/migrations` and checks each is in `ErrorCode` (or an explicit ignore list).
- [x] One `TicketStatus` union and `LIVE` list in `src/lib/types.ts`; use it in the row types (`r/[id]/page.tsx:31`, `barber/page.tsx:95`, `bookings/page.tsx:16`, `ActiveBanner.tsx:10`, `AdminBookings.tsx:14`). `whoami()` role as `UserRole | null` (`sb.ts:40`).
- [x] Remove the dead exports knip found (28 exports, 14 types), after checking tests don't use them. Done 2026-12-12 on main `88a5dd6`: a TypeScript-AST scan of `src/`, `e2e/`, `tests/`, `scripts/` found 85 exports no other file names. 79 lost `export` (still used in their own file); 6 with no use were deleted (`Field`, `TIER_LABEL`, `OSM_CREDIT`, `OSM_COPYRIGHT_URL`, `hasSupport`, `MarketingTier`). Kept on purpose: the generated `database.types.ts`, `callRpc` (the typed entry point for new callers) and `LIVE`.

## PR 8 🟡 `refactor:` providers and typed database calls (providers done; generated types left)

- [x] Break the only circular import, `src/lib/session.tsx` ↔ `src/components/PrefsProvider.tsx`: move the prefs context and `useT` to `src/lib` (e.g. `src/lib/prefs-context.tsx`), keep a re-export in the component for one PR, then switch the 131 importers. Done 2026-12-12: `src/lib/prefs-context.tsx`, all 141 importers switched (no re-export kept), guarded by `src/lib/prefs-context.test.ts`.
- [x] `useMemo` the context values (`session.tsx:131`, `PrefsProvider.tsx:60`); move the `usePathname` check into a small child gate so navigation doesn't re-render every consumer. Optionally `t` in its own context. Done 2026-12-12: both values memoised, `BootGate` reads the path (`t` context not split).
- [x] Generate Supabase types (`supabase gen types typescript` → `src/lib/database.types.ts`), `createClient<Database>`, and type `call()` (`sb.ts:25`) by function name and arguments. CI step that fails when the generated file is stale. **In progress:** generated snapshot via Supabase Management API, production/staging schema matched except PostgREST version; added `createClient<Database>`, typed `callRpc` for new callers and migration/source fingerprint test. Legacy compatibility is retained; migrate all remaining RPC/direct query callers and add actual regeneration comparison in CI before closing. 2026-12-12: `call()` now takes only a function name from the generated schema (`RpcName`, compile-time for all ~480 call sites; the 4 helpers that pass a name through take `RpcName` too), and `src/lib/rpc-args.test.ts` checks every literal call site's argument names and required arguments against the schema. Closed 2026-12-12: `call()` without a type argument returns the schema's return type for that function (204 call sites; `call<T>` still names the shape of a `Json` result, 89 sites, which no generator can infer), and `db.billing.test.ts` «generated types match the migrations» runs in CI on every PR: after all migrations it compares every public function and its argument names per overload with `database.types.ts` and lists any difference (729 functions, all equal). A migration that changes a function without refreshing the file fails there.

## PR 9 🟡 `perf:` bundle, first paint and requests (part 1 done: dictionary, lazy tabs, two pollers)

- [x] English dictionary (`src/lib/i18n.ts:7`, ~90 KB gzip on every page): `import('./i18n-en')` only when the language is English. Done 2026-12-12: `loadEnglish()` in `i18n.ts`, called by `PrefsProvider`; English screens show Arabic until it arrives. Measured (raw JS in the built HTML): home 1,233,826 → 964,703 bytes.
- [x] `AppProvider` boot spinner (`session.tsx:120`): render the public pages (`/`, `/login`, `/about`, …) with a null session like `/s/` and `/area/`, so the HTML has content. Done: #348 `c3c6c73`, full CI 48978750176, including no-JS tests.
- [x] `barber/page.tsx:14-58`: `next/dynamic` for `Accounts`, `Reports`, `Invoices`, `Debts`, `SheetImport`, `Catalog`, `ShopEditor`; keep small helpers in their own modules. Done 2026-12-12 except `ShopEditor` in the earlier release; follow-up #358 (`e4fec8b`, CI 49005268929) extracts shared `shrink` and the unsaved flag, lazy loads the editor, and waits for the selected setup section to mount. Barber page initial JS 1,529,510 → 1,100,631 bytes.
- [x] Barber start (`barber/page.tsx:120`): read `is_anonymous` from the session instead of `getUser()`; `Promise.all` the follow-up calls. Done: #347, `ff39fcf`, CI 48978029730.
- [x] One `desk_boot(p_shop)` RPC for the ~14 desk requests (`barber/page.tsx:846-933`); drop `tab` / `identity` from those effect deps. Done 2026-12-12 in `20261212201337_desk_boot_and_batch_saves.sql`: `desk_boot` returns the seven start-up parts (settings, access, entitlements, favorites, home, identity, setup), each through its own function as the caller, null when that part fails; `useDeskBoot` (`src/components/barber/desk/boot.ts`) serves each part's first read from it and falls back to the single call (also when the function is missing: `callOr`, PGRST202). Reload effects unchanged.
- [x] Shop page (`LiveShop.tsx:139`): fetch the public parts on the server in `s/[slug]/page.tsx` (or one `shop_page` RPC). Already on main via #328 (`6640e0f`): the page reads `shop_public` as anon on the server and passes it as `initial`.
- [x] N+1 saves: one batch RPC with a jsonb array for `Catalog.tsx:128` and `ShopEditor.tsx:82` (atomic too). Done 2026-12-12: `shop_services_configure_batch` and `shop_service_minutes_batch` (same migration, all-or-nothing, max 200 rows), tested in `db.billing.test.ts`.
- [x] Polling with no visibility check (`SupportSessionBanner` in `barber/page.tsx:1434`, `LiveShop.tsx:129`): use `usePoll`. (Done 2026-12-12 for both.) Share one realtime channel between `useDesk` and `useBookingChatBadges`. Done 2026-12-12 in `src/lib/live.ts`: one ref-counted Realtime channel per watched thing (`listen`), shared by every `useLive`; the desk queue and its chat badges share the `mine` channel. Tested in `live.test.ts`.

## PR 10 🟡 `refactor:` split the big screens and cover the routes

- [x] Move data access out of the largest components into hooks under `src/lib`: `Accounts.tsx` (41 calls), `barber/page.tsx` (33), `ShopTools.tsx` (22), `Catalog.tsx` (18), `AdminDashboard.tsx` (16). Started 2026-12-12: `useShopTeam` (`src/lib/shop-team.ts`) and `useShopExpenses` (`src/lib/shop-expenses.ts`) hold the team and expenses panels' reads and writes. After the splits (#372, #373) the other calls sit in files of 150–300 lines (desk modules, `accounts/*`, `admin-dashboard/*`); then (same day) `src/lib/shop-services.ts` took `Catalog.tsx`'s service reads and saves (18 → 11 calls; the rest are the stock and items panels, each a few lines) and `src/lib/booking.ts` the shop page's free-slot polling (`useSlotAvailability`) and the booking request (`placeBooking`).
- [x] `src/app/barber/page.tsx` (1,445 lines): split `Desk` into a `DeskProvider` (state, actions) and one component per tab. Part done 2026-12-12: the page is 118 lines; its parts moved to `src/components/barber/desk/` (`types`, `useDesk`, `register`, `requests`, `RequestsTab`, `controls`, `QueueTab`, `nav`, `Desk`). The «الطلبات» tab and the confirmed-booking card are their own components. Then the «المحل» tab (`ShopTab`) and the «المزيد» account menu (`DeskAccountMenu`) became components: `Desk.tsx` 471 → 381 lines. No `DeskProvider`: the tabs get the desk state as typed props, which keeps every dependency visible; a context can come later if more tabs move out.
- [x] `Accounts.tsx` (908), `LiveShop.tsx` (736), `AdminDashboard.tsx` (678): split by section. Part done 2026-12-12: `Accounts.tsx` is 67 lines, its sections in `src/components/barber/accounts/` (`today`, `money`, `staff`, `suppliers`, `reports`, `shared`); `AdminDashboard.tsx` re-exports its five screens from `src/components/admin-dashboard/`. Importers unchanged. `LiveShop.tsx` booking flow data lives in `src/lib/booking.ts`, read-only sections in `src/components/shop/ShopSections.tsx`, and the 3-step booking flow in `src/components/shop/BookingSteps.tsx` (`LiveShop.tsx` reduced to 442 lines).
- [x] Route tests for the risky routes with none today: `account`, `signin`, `password/reset`, `shop-photo`, `admin/purge-shop`, `admin/delete-account` (`push/flush` is covered in PR 4). Existing account/signin/reset/shop-photo tests verified in source; candidate adds 17 mocked admin route cases. Merged in #349 (`d7cc8d0`); the latest verified deployed main includes it.
- No behaviour change: the e2e suite must pass unchanged.

---

## Not in this plan

- Error monitoring (Sentry / `onRequestError`): added 2026-12-15 (R27.9), off until the owner sets `NEXT_PUBLIC_SENTRY_DSN`.
- Checks that need a run: load test for the booking and queue races, Railway's `X-Real-IP` behaviour (PR 6 checks it), live storage bucket policies, Supabase Auth rate limits in the dashboard.

## Photo memory follow-up — 2026-12-12

Part 9: decoded ImageBitmap resources are explicitly closed after drawing, including canvas failures. Three regression cases cover resize success, missing canvas context and JPEG encoding failure. All three failed before the fix; full local suite passes 818/818. No measured end-to-end memory claim, migration or deployment; await exact-head CI and release rollout.
