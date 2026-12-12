# HANDOFF

Last updated 2026-12-12 13:10 (Africa/Cairo). Next session, any AI: paste [docs/NEXT_SESSION_PROMPT.md](docs/NEXT_SESSION_PROMPT.md) as the first message (rewritten 2026-12-12 for every agent; no AI signature, per `AGENTS.md`). Active plans: [refactor](docs/REFACTOR_HANDOFF.md), then [Admin Dashboard 3.0](docs/ADMIN_3_MASTER_PLAN.md). Ehlaqly 2.0 now has 92 decisions (76–92 added for the customer app, on `599dc5f`). Owner's answers the same day: Montserrat Arabic font, Paymob merchant and Apple Developer accounts exist, free backups (nightly encrypted `pg_dump`) and staging on a second free Supabase project approved, and Claude does the remaining work. See [the execution plan](plan.md) and [decision-level status](docs/IMPLEMENTATION_STATUS.md).

## The goal

Deliver all 92 decisions in the approved Ehlaqly 2.0 plan on top of existing features, with one part and one PR at a time. Keep the four plans, their prices and limits, and all historical data.

## Where things stand

- 2026-12-12 13:10: Admin Dashboard 3.0 registered (docs only).
  - Repository / branch / HEAD: `mediazone2025-web/ehlaqly`, branch `docs/admin-3-register` from `origin/main` `c529bb6` (#342).
  - Active PR / CI: [#343](https://github.com/mediazone2025-web/ehlaqly/pull/343). Other open PRs at 13:05: #341 (refactor PR 7), #340 draft (MD-02 unified account). Railway not checked from this session.
  - Goal / IDs: A3.1 – A3.11 in [docs/ADMIN_3_MASTER_PLAN.md](docs/ADMIN_3_MASTER_PLAN.md); conflicts D-01 – D-04 in `docs/IMPLEMENTATION_PLAN.md`.
  - Done (evidence): the register, linked from `plan.md`, `MASTER_REQUIREMENTS.md`, `REMAINING_EXECUTION_PLAN.md`, `PROGRESS_TRACKER.md`, `IMPLEMENTATION_STATUS.md`; `docs/NEXT_SESSION_PROMPT.md` rewritten for any AI.
  - Migrations: none. Tests: docs only; `node scripts/migration-order.cjs check origin/main` (result in the PR). tsc / vitest / build not run (no code changed).
  - Merged / migrated / deployed / verified: no / n.a. / no / no.
  - Blockers: the older full Admin 3.0 prompt is not in the repo; A3.6 / A3.7 need the owner's money rules; refactor parts 6 (production SQL check) – 10 still open; branches `feat/offline-nearby-reopen` and `feat/ehlaqly-unified-account` had activity today.
  - Next exact action: merge this docs PR after CI; continue the refactor from `docs/REFACTOR_HANDOFF.md` «نقطة الاستئناف» step 1; after the refactor, A3.1 (evidence table of critical fixes) then A3.3 (Shop ID migration via `node scripts/new-migration.cjs shop_public_code`).
  - Do not repeat: Admin 2.0 items already done (`docs/ADMIN_2_IMPLEMENTATION_PLAN.md`); no Admin 3.0 code before the gate.

- 2026-12-12: [Refactor continuation prompt and rollout evidence](docs/REFACTOR_HANDOFF.md). The staging project had the alias function and migration history but lacked the auth trigger. The corrective migration recreates it when absent. Verify staging before completing the production database rollout.

- 2026-12-12: refactor plan PR 6 (#339, migration 20261212013344). Owner approved codes for +20 only and a minimum of 8 characters for new passwords. Existing passwords remain valid. Railway has `OTP_SECRET` in staging and production. Deploy and verify the app in each environment before applying the migration there. Pending: live proxy header verification, Supabase dashboard rate limits, and the nonce CSP rollout decision.

- 2026-12-12: refactor plan PR 5 (#337, no migration): offline sales move to «محتاج مراجعة» on a P0001 business refusal with a hint. Session expiry, timeout, and server failures keep the sale queued. Account, sign-in, reset, phone link and reset-by-mail answer 503 on a DB error. OTP and mail rate-limit selects refuse on error. Ticket and bookings pages keep the last queue. Failed reads show «ماقدرناش نحمّل». Paymob errors are logged.

- 2026-12-12: refactor plan PR 4 (#336, migration 20261212011930) retries failed push, caps attempts and authenticates flush calls. Merged. Migration applied and verified in staging and production. Each environment has its own secret and endpoint.

- 2026-12-12: refactor plan PR 3 (branch `perf/indexes-rls`, migration 20261212010928): `tickets_customer` and 8 FK indexes, RLS on tickets / invoices / subscriptions / shop_usage / shop_pay_settings runs `auth.uid()` / `is_admin()` once and the shop checks as `shop_id in (my_staff_shop_ids())`, `nearby_shops` / `shops_search` bbox in its own branch for `shops_geo`. Merged as #335. Applied on staging and production. Staging plans confirmed both index paths; public search verified in both environments.

- 2026-12-12: refactor plan PR 2 (branch `fix/reminders-races`, migration 20261212010408): old `ehlaqly-reminders` cron job unscheduled and `reminders_tick` dropped (no more double «ميعادك قرّب»), `requests_tick` notifies only when it expired something, `book` auto-accept falls back to a request only on P0001, chair / staff limits lock the shop row, chairs readable only for a visible shop, its staff or the admin. Merged as #334. Applied and verified on staging and production. Railway production deployment passed.

- 2026-12-12: refactor plan PR 1 (`docs/refactor.md`, branch `security/function-grants`, migration 20261212005745): old 9-argument `register_owner` closed, `sub_state` / `ticket_limit` / `plan_quote_for` / `slot_taken` closed to the browser, new functions start closed (grant every new RPC by name), `faq_miss` capped per user / IP, `db-map.cjs` prints every overload. Anon allow-list test `ANON_FUNCTIONS` in `db.billing.test.ts`. Merged as #333. Migration applied and verified on staging and production. Supabase owns the remaining provider-role default. Railway production deployment passed.

- 2026-12-10: booking reminders (30 / 15 min), live chat per confirmed booking, «أنا في الطريق» / «وصلت» and late notice for both sides, admin settings and log (branch `feat/booking-comms`, migration 20261212000400, register BC.1 – BC.10). Apply 20261212000400 after merge; it adds the pg_cron job `ehlaqly-booking-reminders` and the private bucket `booking-chat`. Also fixes the repeating ticket card on `/r/[id]`. Native iOS / Android push still needs the APNs key and `FIREBASE_SERVICE_ACCOUNT`.
- 2026-12-10: launch review P1-1 (branch `perf/shop-ssr`, no migration): the public shop page `/s/[slug]` reads `shop_public` on the server (anon key, the same reply every visitor gets; only a whole reply, `isFullShop`) and hands it to `LiveShop` as `initial`, so the HTML has the name, photos, services and prices. `AppProvider` no longer shows the «احلقلي» boot screen on `/s/`: the context is null until the saved state loads (`CustomerOnly`, `LiveShop`, `SafetyActions` read `useOptionalSession`). `?preview=1` still loads in the browser with the staff session and stays noindex. Shop name visible: 1.9–4.0 s → 0.3–0.65 s (good network), 4.4 s → 1.0 s (slow 4G, CPU ×4). New e2e `e2e/shop-ssr.spec.ts` (JS off + hydration). Other customer pages still wait for the saved state.
- 2026-12-10: fix (branch `fix/location-log-once`, migration 359): a shop opened with its place in one step wrote two location log lines; it now writes one. Apply 359 after merge. The two doubled lines already in production (Äł Dëżäł, Salon belel) stay as history.
- 2026-12-10: Location System 2.0 (R9.7b, branch `feat/location-system-v2`, migration 358) merged as #318 and migration 358 applied on 2026-12-10; Railway deploy waits for the owner. See [docs/LOCATION_SYSTEM_2.0.md](docs/LOCATION_SYSTEM_2.0.md). Next: deploy, then show the owner the dry run (`node scripts/location-dry-run.cjs`, now 6 shops would be hidden: صالون البرنس, Lala barber shop, ElShita, AZ3, and the seed test shops Hamed (test), Maher (test)), apply only with their OK, in admin «إدارة المواقع الجغرافية» («فحص تجريبي» → «طبّق النتيجة»). OSM import done on 2026-12-10: 83 places ([docs/OSM_IMPORT_GUIDE.md](docs/OSM_IMPORT_GUIDE.md)). Noted bug, not fixed: on `/r/[id]` the «تذكرة الحجز» card repeats and the count grows over time.
- 2026-12-10: decision 85 closed (branch `feat/v2-usual-barber`, migration 356): `my_bookings` gives `barber_id`; the home «احجز تاني» card adds «احجز عند حلاقك المعتاد» (most finished visits, `usualBarber`), opening the shop with `?barber=`; a barber who left is dropped on the shop page. Apply 356 after merge.
- 2026-12-10: decision 91 closed (branch `feat/v2-notify-kinds`, migration 357): two new switches in Settings, «تغييرات الحجز» (`changes`: new time proposed / answered, late customer, shop stopped requests) and «تذكير الحلاقة» (`reminder`, was under offers). Warnings stay always on. Decision 85 merged as #312, migration 356 applied.
- 2026-12-09: owner cancelled decision 72 («دي هنلغيها اصلا»): the customer home no longer shows Google shops (`GoogleNearby`, `/api/places/nearby` and `external-places` removed). A shop page still reads its own linked Google place (`/api/place`). Owner also put Sign in with Apple back on («هنعملو عادي»): it needs a Services ID and a `.p8` key in Supabase Auth.

- 2026-12-09: launched for selling (owner). Test data removed from the live DB: the seed (`seed-dev.cjs --remove`), the «(تجربة)» demo set on `01599992xxx` (5 shops, 11 accounts), `tracyphillips…@gmail.com` and one nameless anonymous sign-in. Owner's decision on booking: a full account, or name + phone with no account; the no-account way needs a WhatsApp code once per device, and a proven number merges that number's guests into one account. Branch `feat/guest-booking-verified-merge` (migration 352). After merge + migrate: merge the 20 existing duplicate guests (18 with no data, 2 «Gerges Mafia» guests with a booking and favourites) with the same `merge_guest_account` + delete sign-in.

- Of 92 decisions: 57 implemented with test evidence, 31 partially implemented, 0 unimplemented, 4 need verification (`docs/IMPLEMENTATION_STATUS.md`). The register has 214 / 220 done; the 6 left are R9.5, R26.3, R27.8, R28.2, R30.1, R31.2. Decision 46 is implemented and tested on this review branch.
- Existing production deployment `bea4d2e4-9a70-4d61-b93f-755b14c39198` serves `8752303`; public checks succeeded and the removed home service redirects to bookings.
- The original release blockers remain tracked in the previous plan. Railway approval, the database ledger, staging and restore readiness are tracked in [the deployment checklist](docs/DEPLOYMENT_CHECKLIST.md).
- GitHub showed one remote branch and no open PR before this part. Prior unmerged backup branches named in the previous handoff were not available in this checkout.

- 2026-12-07: the owner decided to keep the queue on Business (`chain`) as it is. No entitlement change; the queue stays on Pro and Business.

- 2026-12-07: manual payments are the only active method (Paymob stays off). Owner wants two receiving numbers, each on both methods: 01044322905 and 01015820260 (InstaPay link for `mohamed.hamed.salah@instapay`). Done: #235 (migration 326) and #236 (migration 327) merged, applied and deployed (`8732d34`); both numbers set on the live database with the exact value `admin_set_pay_accounts` writes (logged in `platform_audit_log`), and `pay_targets()` returns the two accounts. The owner can change them from «مراجعة المدفوعات».

- 2026-12-07: manual payment settings (migration 328, branch `feat/v2-manual-pay-settings`): the team edits the temporary days (1–14, default 7, still once per shop), the payment instructions, the confirmed / refused texts and how long transfer pictures are kept (nightly erase keeps the SHA-256). Merged as #238 and live.

- 2026-12-07: screen redesign (part B) started with the customer home (decisions 80, 82; branch `feat/v2-customer-home`). Primary buttons still use the blue `--accent`; the green is on the «أقرب حلاق ليك» card (`--ok`). The owner decided on 2026-12-07 to keep the primary buttons blue («سيبها زرقا»); green stays on highlight cards only. Customer home merged as #239.

- 2026-12-07: shop page (decisions 83, 84; branch `feat/v2-shop-page`). The «اتصال» button from the owner's picture is not shown: the shop's phone reaches a customer only after booking, when the shop allows it (`booking_ticket_info`); «المواعيد» takes its place: the owner confirmed on 2026-12-08 («سيبها المواعيد»), so no public call button. Shop page merged as #240.

- 2026-12-08: quick booking, merged as #241 and live: «أقرب دور» / «ميعاد محدد», the estimated wait card from `shop_queue_state`, «تأكيد الحجز». Next screens: «حجوزاتي», «حسابي», then the barber screens.

- 2026-12-08: «حجوزاتي» (branch `feat/v2-my-bookings`): three tabs (القادمة / السابقة / الملغاة), the upcoming card with the big booking number, people ahead, expected wait (system shops), «تفاصيل الحجز» and «اللوكيشن» / «هتأخر شوية» / «إلغاء الحجز». No SQL. Merged as #243 and live.

- 2026-12-08: «حسابي» (branch `feat/v2-account`): «أهلاً يا (الاسم)» with an edit icon (`ensure_profile`), one menu list, «ساعدنا نطور احلقلي» as a support ticket, a red «تسجيل الخروج». No SQL. Merged as #244 and live.

- 2026-12-08: owner's decision: the app opens light and «احترافي» by default, not dark («خلي الوضع الاساسي للابلكيشن وضع المود الفاتح و الاحترافي مش الدارك مود»); a saved choice is kept. So the barber sign-in stays light (the dark picture is overridden) and gains «تصفح الباقات والأسعار». Merged as #245 and live.

- 2026-12-09: Admin 2.0 started (owner brief, 37 sections): tracker [docs/ADMIN_2_IMPLEMENTATION_PLAN.md](docs/ADMIN_2_IMPLEMENTATION_PLAN.md). Phase 1 first slice: one confirm sheet with no typed name (migration `admin_purge_one_confirm`), grouped collapsible sidebar with waiting counts, shop actions in one «⋯» menu. Earlier today: #263 (activate / verify / contact buttons, migration 333 after a timestamp clash fixed in #265).

- 2026-12-08: admin (owner, branch `claude/admin-interface-tuning-bf5491`, migration 330 `admin_purge_shop`): on a computer the admin sections are a sidebar on the right (phones keep the row on top); distinct icons for «الحسابات» and «المحتوى». Owner's decision: «امسح المحل نهائي» in «كل المحلات» deletes a shop for good with every booking, invoice, receipt and review (permission `accounts.delete` + fresh 2FA, the shop name typed back, refused while it has branches; customers with live bookings told; `platform_audit_log` row; photos removed by `/api/admin/purge-shop`). The owner's account stays. Remember R28.2: the owner wants the seed shops kept until a backup exists.

- 2026-12-08: shop sign-up in 3 steps and the plan by a question: merged as #250 and live.

- 2026-12-08: «اختيار الخدمات» checklist: merged as #251 and live.

- 2026-12-09: decision 79 closed (#306): «عندك حساب؟ ادخل» on the booking confirm step opens `SignInSheet` (phone + password via /api/signin, or Google) over the shop page; the step and choices stay. e2e `booking-signin.spec.ts`; local e2e 29/29. Next: decision 85.
- 2026-12-09: customer area suggestions (owner: «اقترح عليه أماكن أو مناطق احلقلي موجود فيها already», branch `claude/areas-live`, migration 353 `areas_live`): the area picker, the landing area chips and the area page «مناطق تانية» show only areas with live shops; the barber shop form keeps every active area. Apply migration 350 from an up-to-date `main` after merge.
- 2026-12-09: decision 69 closed (#299): the request page (`/r/[id]`) showed «قدامك N» and the near-turn alert for «محل بسيط» too; both now only for queue shops (bookings page already gated on mode). e2e `request-queue.spec.ts`. Next: decision 72.
- 2026-12-09: decisions 59 and 60 closed (#297): `PLAN_QUESTIONS` moved to src/lib/plans.ts and shown in «الاشتراك» too (pick by need, then cards with server prices); the comparison table stays folded. e2e plans.spec.ts; local e2e 26/26. Next: decision 69.
- 2026-12-09: decision 55 closed (#295): `toAppError` turns any English technical message into plain Arabic with the next step (network → code `offline`, JWT → `session_expired`, permission, timeout, duplicate, else a generic «كلّم الدعم»). `isOffline` also reads the `offline` code. Unit tests; local e2e 26/26. Next: decision 59.
- 2026-12-09: decision 53 closed (#294): confirms added to «مجاش» (bookings and chair), deleting an offer / add-on / custom role, removing a worker's account, removing the logo and cancelling a plan order. e2e no-show confirm; local e2e 26/26. Next: decision 55.
- 2026-12-09: decision 52 closed (#293): empty states that can start something now carry the first action (home «الجاي» → «حجز جديد», empty products/drinks → «… جديد»). e2e workflows; local e2e 25/25. Next: decision 53.
- 2026-12-09: decision 47 closed (#291): the desk's «حجز جديد» / «إضافة زبون» (DeskBooking) now opens in a bottom sheet instead of an inline card; inventory of short (sheet) and long (page) flows in IMPLEMENTATION_STATUS row 47. e2e workflows updated; local e2e 25/25. Decision 44 waits for the owner's visual approval. Next: decision 52.
- 2026-12-09: decision 43 closed (#288): tests only. e2e `setup-guide.spec.ts`: the state-based setup guide shows «جاهز 2 من 5», ✕ calls `shop_setup_dismiss`, stays hidden after reload. Local e2e 25/25. Next: decision 44.
- 2026-12-09: decision 39 closed (#286): one undo window `UNDO_MS` (10 s, src/components/ui.tsx) for a fresh sale («تراجع» = `pos_void` reason «تراجع»), a walk-in and deleting an expense; after it the button goes. e2e in quick-sale.spec.ts; local e2e 24/24. Next: decision 43.
- 2026-12-09: decision 33 closed (#284): the desk calendar (day / week) lists the free half hours from `shop_slots` under each day's bookings. e2e `calendar.spec.ts`. Next: decision 39.
- 2026-12-09: decision 24 closed (#282): offline quick sales. `src/lib/offline-sales.ts` queues a `pos_sell` that failed for lack of a connection under `ehlaqly:offline-sales:v1:<uid>:<shop>`; Pos sends it on load and on `online` with the same `p_key` (server dedupes). Unit test + e2e; local e2e 22/22. Next: decision 33.
- 2026-12-09: decisions 16 and 22 closed (#280): `FirstHint` in GuidedTour.tsx shows one line the first time each desk section opens on a device; «فهمت» stores `ehlaqly:hint:v1:<tab>`. e2e `first-hint.spec.ts`; full local e2e 21/21. Decision 22 = decision 14. Next: decision 24.
- 2026-12-09: decision 14 closed (#278): the summary and optional close were already there (#261); DB test now checks the drawer difference and its reason stay on the closed day. Next: decision 16.
- 2026-12-09: decisions 13 and 23 closed (#276): DB test, the least data for a worker (name), a service (name, price) and a product (name, price), the rest filled in later. No code change. Next: decision 14.
- 2026-12-09: decision 9 closed (#275): tests only. e2e: «خلص والفاتورة بعدين» calls `shop_close_ticket` checkout and stays, «خلص واعمل الفاتورة» opens the sale on the booking; DB: checkout makes no receipt. Next: decision 13.
- 2026-12-09: decision 8 closed (#272): `pull_next` locks the chair (`for update`) and skips a ticket another chair is taking (`for update of tk skip locked`), so the cron ticks and the desk can't double-seat. DB test: free chairs take the queue on their own (`lock_shop` → `settle_shop`), a moved customer waits for their chair, a busy chair takes nobody. Migration `20261212000337_pull_next_locks.sql` (apply after merge). Next: decision 9.
- 2026-12-09: decision 7 closed (#268): the desk's «دلوقتي» booking adds a person with no data: «زبون» on the haircut (or the first service), button «ضيفه للدور»; name / phone / services stay optional; the same retry-safe `shop_desk_book_retryable`. No SQL. Next: decision 8.
- 2026-12-09: decision 4 closed (#266): tests tie the approved plan matrix to the desk (`desk-access.test.ts`) and to the `plans` table (`db.billing.test.ts`); the live `plans` features were read and match. No code change. Next: decision 7.
- 2026-12-09: decision 2 closed (#264): `register_owner` (6 args) returns the same shop for the same owner and shop name within 10 minutes (double tap / lost answer), under a per-account lock. Migration `20261212000332_register_owner_once.sql` (apply after merge). Part ج continues with decision 4.
- 2026-12-08: new booking request (#262): the request card shows «عدد الأشخاص» always and a third button «اقترح موعد آخر» next to اقبل / ارفض (the same `shop_propose_time`, the customer must agree). No SQL. The barber screens of part B are done; next: part ج.
- 2026-12-08: day summary (#261): «الحسابات» ← «اليوم» opens, for the owner, on «ملخص اليوم»: the day's net on a dark card, then المبيعات / المصروفات / تكلفة المنتجات / مستحقات العمال / عدد الزباين / التحصيل النقدي / التحويلات, and «تقفيل اليوم» that takes the owner to the shift close. From `acc_report` (today) + `acc_day_report`, no SQL. Next barber screen: new booking request.
- 2026-12-08: quick sale (#260): the POS opens on «بيع سريع بالمبلغ», a big amount, كاش / تحويل (instapay) / آجل (name + phone), «تسجيل عملية البيع» and «إضافة تفاصيل الفاتورة عند الحاجة» for the detailed sale. Same `pos_sell`, no SQL. Next barber screens: day summary, new booking request.
- 2026-12-08: barber home (#253, `feat/v2-barber-home`): greeting by name and hour, «إجراءات سريعة» (إضافة زبون / حجز جديد / فاتورة جديدة). The day's numbers are in «ملخص النهارده» from #247. No SQL. Next barber screens: quick sale, day summary, new booking request. Another session (`claude/simplify-constants-…`, #247) is working on barber settings and the home summary: check its PRs before touching the barber home. Next: 3-step register, plan by question, services, home, quick sale, day summary, new booking request. Payment review in the admin dashboard: [docs/MANUAL_PAYMENT_SYSTEM.md](docs/MANUAL_PAYMENT_SYSTEM.md).

- 2026-12-08: Meta Pixel for Facebook / Instagram ads (register M-01, branch `claude/nervous-saha-c1467f`): dataset «ehlaqy» `1472860501729846`. Set `NEXT_PUBLIC_META_PIXEL_ID` on Railway BEFORE the deploy (it is baked in at build time). Events: PageView, CompleteRegistration, Login (custom), Schedule. No SQL.

- 2026-12-08: simpler shop settings (owner, branch `claude/simplify-constants-63715a`, migration 329 `simple_fixed_settings`): removed «الحجز بميعاد» (fixed 30 min / 14 days), «أقصى انتظار», «أوقات الراحة», «أجازات وأيام خاصة»; the barber profile loses its services, extra services, own prices and days off; chairs show the number and the barber name with one «اقفل / افتح الكرسي» button; the POS loses the invoice discount, promo code and tip boxes. The migration resets existing values and closes the setters. New «ملخص النهارده» card at the top of «الطلبات» (requests, queue, free chairs, bookings, customers done, sales). Apply migration 329 after merge.

- 2026-12-08: nightly encrypted backup (R30.1, free route): `.github/workflows/backup.yml`, certificate `scripts/backup-cert.pem`, private key outside the repo at `D:\ehlaqly-backup-key\`. Restore steps in `docs/ROLLBACK_PLAN.md`. Runs once the repository secret `BACKUP_DATABASE_URL` is set; restore drill waits for staging.

- 2026-12-08: full launch audit, first round: [docs/LAUNCH_READINESS.md](docs/LAUNCH_READINESS.md). Verdict NO-GO for a public launch, conditional GO for a closed pilot after P0 (no backups, no staging, test shop «Hamed (test)» visible to customers, admin MFA). Owner decisions: stay on Supabase Free with a free nightly backup and move to Pro with the first paying shop; «سيستم» keeps the queue; the barbers page copy now claims only what exists; P0 next. Uncommitted lazy-loading work sits in `D:\ehlaqly` on `feat/v2-account` (not from this session).

- 2026-12-08: staging database `ehlaqly-staging` (Supabase Free, eu-west-1; URL in `.env.local` as `STAGING_DATABASE_URL`) and a successful restore drill of the nightly backup into it (115/115 tables, row counts equal). Steps and result in `docs/ROLLBACK_PLAN.md`. Staging site live the same day: https://ehlaqly-staging-staging.up.railway.app (Railway project «Ehlaqly SaaS», environment `staging`, service `ehlaqly-staging`, EU West, serverless so it sleeps when idle, deploys every push to `main`). Variables: only the staging Supabase URL, anon key, service key and `NEXT_PUBLIC_SITE_URL`; no BeOn, Resend, VAPID, WhatsApp or Maps, so it sends nothing. Staging auth Site URL and redirect `…/**` point at it. Tests there the same day: seed-dev remove + seed (35/35) and barber / admin checks all pass (`docs/ROLLBACK_PLAN.md`). **Found and fixed:** the backup had no grants (`--no-privileges`), so the restored copy let `anon` run every function; staging's grants now equal production's, and the nightly backup keeps grants and fails without them. Staging service key is in `.env.local` as `STAGING_SUPABASE_SERVICE_ROLE_KEY`. Next: load test (k6) on staging, screens clicked through on staging.

- 2026-12-08: plan payment card (owner): one receiving number 01044322905 (01015820260 removed on the live database, logged in `platform_audit_log` as `pay_accounts.set`), name shown as «محمد ح*** ص***». The pay screen shows InstaPay (mark, number + copy, link) and below it «فودافون كاش أو أي محفظة» (number + copy, name). No SQL.

## Waiting on another phase

| Requirement | Waits for |
| --- | --- |
| R9.5 | Owner-managed Google and Supabase settings. |
| R26.3 | Owner enrollment and activation of admin MFA. |
| R27.8, R30.1, R31.2 | Staging, approved backup and tested restore, rollback readiness and release approval. R30.1 was deferred by the owner in the previous plan. |
| A3.1 – A3.11 | The refactor plan (parts 6 – 10) and A3.1; A3.4 waits for A3.3; A3.6 / A3.7 wait for the owner's money rules. |

## Files involved

- `docs/EHLAQLY_V2_MASTER_PLAN.md`, `docs/IMPLEMENTATION_STATUS.md`, `plan.md`, QA, security and deployment documentation.
- `src/app/globals.css` and `src/app/layout.tsx` apply the shared Montserrat Arabic Bold font.
- `e2e/typography.spec.ts` checks the actual Montserrat Arabic Bold font used to render text on a mobile viewport in RTL and LTR.

## What changed (this round)

- 2026-12-09 #310 (#304 parts 2 and 3, migration 355): legacy shops get one «حدّث موقع محلك» notice and a dashboard banner that opens «تحديث موقع المحل»; admin map tab «مراجعة مواقع المحلات» (`admin_shop_locations`, `admin_ask_location_update`, once a day). `areas_live` is by city (`nearest_city` for legacy pins) with the governorate; `nearby_shops` keeps only shops inside the circle; the customer search widens 5 → 15 → 30 km by itself when empty. No shop is moved or hidden.
- 2026-12-09 #304 part 1 (migration 354): shop place = governorate + city (tables `eg_governorates` 27 / `eg_cities` 247, readable by the browser), full address in `shops.area`, a checked pin through `shop_set_place` (start point and outside Egypt refused; outside the governorate needs a confirm → `location_status = 'review'`). `shop_set_contact_location` now saves only the phone. Old shops stay `legacy`. Next: part 2 (owner alert «برجاء تحديث موقع محلك», admin review, branch pins) and part 3 (customer governorate/city picker, `areas_live` by city, nearby radius widening + circle filter).
- Mapped the 75 decisions to source, earlier requirements/PRs and acceptance checks. Implemented the owner's revised decision 46 with self-hosted, OFL-licensed Montserrat Arabic Bold (700) for both interface languages.
- Baseline 547 Vitest tests and TypeScript passed. Candidate production build, 11 Chromium tests, TypeScript, migration-order check and dependency audit passed locally. This part has no database migration.

## What failed and why

- Production database migration ledger and the live integrations were not independently verified in this pass. GitHub reports main unprotected and declined to list branch rules for this private repository.
- The latest repository copy contains old queue entitlement assumptions. Switching off the feature without addressing booking and lifecycle paths could strand existing work.

## Next step

Order agreed with the owner on 2026-12-07 (one part per PR):
1. Code with no outside dependency: simple / full desk view (11, 12, 31) done in migration 319; hide amounts (41) and partial debt payments (37) done in migration 320; pause bookings (34, migration 321), «هتأخر» (71, migration 322) and quick sale (18) done; opt-in haircut reminder (88) and booking share link (89) done in migration 323; 3-step booking (65) done; next security (R27.4, 73, RLS matrix).
2. Security: R27.4 OTP and no account enumeration; sign a device out on the server (73); RLS matrix tests.
3. Business queue, after the owner answers.
4. Integrations with the owner's accounts (code for Paymob + Apple Pay and the Apple sign-in button done in migration 324 (branch `feat/v2-integrations`); waiting for the owner's keys): Google Places key and billing, Google sign-in name and logo (R9.5), Paymob plan payments and Apple Pay, Sign in with Apple (76), mail domain.
5. Before launch: staging, nightly backup and restore drill, monitoring, R28.2 cleanup with the owner's yes, Go / No-Go.

2026-12-11 Smart startup V2. The branch updates intro completion, session-driven routing, plan defaults and permission-aware GPS refresh. Location System 2.0 already provides the location editor, branch separation and admin review. Pending CI, live verification, native QA and the remaining startup/location requirements.

Smart startup V2 part 1 deployed on 2026-12-11 (#330, 272cb1d, Railway 20cad52b). Public routes and returning guest mobile simulation passed. Part 2 adds customer and shop permission sheets, a manual escape path and stricter GPS validation in the shop editor. Registration and System Only use location-record copy. Local build, type check, 668 Vitest and 35 Playwright tests passed against the December 12 refactor PR 1 baseline. No schema migration from this branch. Check CI and the exact Railway deployment after merging. Native and offline staff QA are still open.
