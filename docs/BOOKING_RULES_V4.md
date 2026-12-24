# Booking Rules and Admin 4.0 (V4)

The owner's brief of 2026-12-22 (`EHLAQLY_BOOKING_RULES_ADMIN_V4.md`) checked against the code and the migrations at `099577a`.
Status words: **works** (code and tests exist), **partial**, **missing**, **to check** (exists, not verified for this brief).
«Works» describes the repository. It does not say that somebody checked it signed in on production.

## Delivery stages

| Stage | Scope | Status |
|---|---|---|
| V4-1 | Audit, conflicts, definitions, sources | Done: this file |
| V4-2 | Status log, watching without penalties | Log, report and early no-show flag live since 2026-12-22 (#720). The report opened signed in on production on 2026-12-23. The customer's objection to a no-show is live since 2026-12-23 (#758). Open: the first real logged booking and the first real objection |
| V4-3 | Admin dashboard, available sources, alert centre | Partly live: alert centre (#762), days of use and activity (#781), OTP use (#785), install counts without Play Console (#795), site visits by device and source (#814); the rest is open |
| V4-4 | Penalties, after approval, step by step | D1 to D3 decided by the owner on 2026-12-23 and live (see «Decisions»). The V4 steps are not built |
| V4-5 | Full tests, UI review, release | Per part |

## Requirements

| ID | Requirement | Status | Evidence or gap |
|---|---|---|---|
| 1.1 | Manual accept on Basic, manual or automatic above; System has no marketplace | works | `shops.auto_accept`, `shop_listed`; R5.4–R5.6 |
| 1.2 | 10 minutes to answer (one reminder to the owner after 5), then expiry and a notice | works | `requests_tick` (`20261224032931_request_reminder.sql`); R10.7 |
| 1.3 | Reject without a reason; cancelling an accepted booking needs one | works | `shop_respond`, `shop_queue_cancel`; R10.8, R10.10. `shop_remove` still cancels a queued customer with no reason |
| 1.4 | Another time needs the customer's yes; customer cancels before service | works | `customer_answer_proposal`, `cancel` |
| 1.5 | 10 minutes of grace, then wait, cancel or move | works | `expire_grace`. Fixed here: two missed calls could cancel an appointment before its time plus the grace |
| 1.6 | No-show record, warning on repeats, block at this shop | works | `shop_block_request`; R10.12 |
| 1.7 | Customer reminders 30 and 15 minutes before | works | `booking_comms()` default offsets |
| 2.1 | Separate statuses, with who changed them | works | `booking_status_log` (this change) |
| 2.2 | A no-show counts only after the time and the grace | works | `20261222235204_early_no_show_not_counted.sql`: a barber can still press it early, but it is recorded as `early` and does not count (decision D3) |
| 2.3 | Customer objection | works | `20261222221943_no_show_objections.sql`: one per booking, up to 14 days, four fixed reasons, no free text. The team decides in admin «الحجوزات» from the status log. An open or accepted objection leaves the no-show out of the live 3-in-30 stop; a rejected one counts again. An accepted one also comes off the no-show count shops see. The shop is not told yet |
| 2.4 | Customer steps: notice, warning, 24 hours, 7 days, review | missing | Not wanted now: the owner kept the live 3-in-30 rule (decision D1) |
| 2.5 | Shop measures and steps | partial | Measured here, and shops that reach an approved limit are listed and logged (2.6). The steps (warning, freeze, review) are built behind a switch that is off (`20261224012456_shop_rules_freeze.sql`), released 2026-12-24 (#837) |
| 2.6 | Central settings, violation log, appeals, lifting | partial | Watching only. `20261223212802_shop_rules_watch.sql`, `AdminShopRules.tsx` (admin «متابعة المحلات» → «قواعد المحلات»): seven limits with a preview before saving, exemptions with a reason, and a log written once a day (`shop_rules_tick`). Customer objections and lifting their stop work (2.3). Notices to shops, freezing, lifting and a shop's appeal (AC-05, AC-06) are built in `20261224012456_shop_rules_freeze.sql` and `ShopFreeze.tsx`, released 2026-12-24 (#837) switched off; turning them on is the owner's decision after watching |
| 2.7 | Rules shown to both sides before booking | works | `BookingRules.tsx`: on the customer's confirm step and in the barber's «الطلبات»; the terms page carries the same rules. No fee or fine. The text states the 10 minutes of grace: change it if a shop can ever set its own `grace_minutes`. `20261223180843_chair_no_show_rules.sql`: «مجاش» on the chair now follows D2 and D3 too |
| 3.1 | Store installs, APK, desktop and PWA counts | partial | «تحميل التطبيق» on the admin home: presses on our Google Play links, APK downloads and browser installs, per device (`admin_install_counts`, `AdminInstalls.tsx`, `20261223172111_admin_install_counts.sql`; anonymous, in `landing_cta_daily`). Real Play installs stay in Play Console and show «غير متاح»; iPhone home-screen icons, QR scans and the `/play` link in notices are not counted |
| 3.2 | Site visits, device, UTM | partial | «زيارات الموقع» on the admin home: devices per day, visits (a new one after 30 idle minutes), by device and by source from `utm_source` or the page before (`admin_site_visits`, `AdminVisits.tsx`, `20261223212644_site_visits.sql`; anonymous, in `site_visits_daily`). Campaigns are only on new shops (`admin_signup_sources`). A device that comes on several days counts once each day, because no id is kept |
| 3.3 | DAU / WAU / MAU, open shops, inactive accounts | works | `20261223142351_activity_days.sql` (`activity_ping`, `admin_activity`), «النشاط والرجوع» on the admin home. Live 2026-12-23 (#781). Nothing is known before that day; the 7, 14 and 30-day numbers fill up with time |
| 3.4 | Retention, first booking, drop-off | works | Same report: day 1, 7 and 30 after sign-up, sign-up to booking to finished haircut, who booked again. Live 2026-12-23 (#781) |
| 3.5 | Booking quality with clear denominators, median reply, shop order with a minimum sample, by governorate | works | `admin_booking_quality`, `AdminBookingQuality.tsx` (this change); also AC-03 |
| 3.6 | Subscriptions, MRR, revenue, expenses, profit | works | `admin_books`, `admin_stats`, ledger |
| 3.7 | Support, resolution time, push health | works | `admin_support_report`, `admin_ops_summary` |
| 3.8 | OTP use | works | «أكواد التحقق» on the admin home: asked for, used and not sent, per purpose, for the chosen period (`admin_otp_usage`, `AdminOtpUsage.tsx`, `20261223150226_otp_usage_daily.sql`). `otp_codes` is emptied daily, so `otp_daily` keeps counts only (no phone, e-mail or IP) from the day of the migration. «Not sent» means the provider refused the message; delivery to the phone and the cost are not known |
| 3.9 | Adjustable alert centre | works | «مهام عاجلة» alerts from a number the team sets per item (0 = off), what alerts comes first; `admin_ops_alerts`, `admin_ops_alerts_save` (`20261222232636_admin_ops_alerts.sql`). In-app on the admin home only: no push or e-mail to the team |
| 6.1 | Admin registers a shop, with drafts | works | `shop_drafts`, `AdminShopDrafts.tsx`: owner, phone, shop, place, plan. «كمّل بيانات المحل» (`AdminDraftSetup.tsx`, `20261223221650_shop_draft_setup.sql`) adds e-mail, services with prices, hours, staff names, logo and photos, now or later; the draft says what is missing. The set goes into the shop when its owner claims it, through the owner's own functions and plan limits. Other services than the ten standard ones stay with the owner. No payment data is entered here |
| 6.2 | The owner proves the phone and takes the shop; staff never get a password or session | works | `claim_shop_draft` needs the owner's own verified phone |
| 6.3 | Separate permission for assisted sign-up | works | `shops.assist` (`20261222141023_assisted_signup_handover.sql`): super admin, admin, and any custom role that gets it; support does not. A plan other than Basic still needs `plans.edit` |
| 6.4 | Recorded consent and a one-use handover link that can be sent again | works | `consent_via` + `consent_at` are required. `admin_shop_draft_invite`: 7 days, only the hash is stored, a newer link stops the older one, 1 minute apart, 10 at most, dead after the claim. The link shows the shop name and the last 2 digits only; the claim still needs the verified phone. Staff send it from their own WhatsApp, so delivery itself is not tracked, only made and opened. The owner can refuse («مش محلي») |
| 6.5 | Duplicate check before creating | works | Refused: a verified number that already owns a shop, or a second open draft (safe when two people save at once). Asks first: the same shop phone, or the same name within 500 m |
| 6.6 | Assisted against self-registered counts | works | `admin_assisted_stats`: last 30 days, per team member: saved, invited, claimed, live, paying (each its own column) |
| 6.7 | Audit of who created it | works | `created_by` and the audit trigger on `shop_drafts` |
| 7.1 | CRM stages, notes, follow-ups, assignment, bulk assignment | works | `admin_crm*`, #707 |
| 7.2 | Import leads that have no shop yet; do-not-contact | works | `20261223153842_shop_leads.sql`, `AdminLeads.tsx` (admin «متابعة المحلات» → «محلات لسه ما سجلتش»). The mobile is the key: repeated, already registered and «do not contact» numbers are refused, 500 lines a file, the check saves nothing. Stage from the notes. Needs `shops.edit` |
| 7.3 | Numbers per salesperson | works | `20261223175121_sales_numbers.sql` (`admin_sales_stats`), `AdminSalesStats.tsx` (admin «متابعة المحلات» → «أرقام فريق المبيعات»). Registered, live, working and paid are separate; median days between steps; late follow-ups. A shop is credited to one person. No commission or target: that is an owner decision |
| 7.4 | One shop file, search, export by permission | works | `admin_shop_detail`, `admin_search`, CSV |
| 7.5 | Platform roles, audit, no impersonation | works | `platform_can`, `platform_audit_log`, read-only support session |
| 7.6 | Tickets, review moderation, targeted notices | works | R25.7, R25.8 |
| 7.7 | Banners, areas, referrals, feature flags | works | R25.6, R21 |
| 7.8 | App versions and update prompt | works | The web app prompts after a service worker update. `AndroidUpdate.tsx`: an Android app older than `ANDROID_PLAY_BUILD` (`src/lib/android-update.ts`) gets a Google Play link it can put off for 3 days; it never blocks. Raise that number by hand after each Play release; it starts at 110, the first one, so nobody is asked yet. The build shows at the end of «حسابي». The APK on `/app` is the older Chrome-based app and is not asked |
| 8 | Whole-product review | partial | Reviewed 2026-12-24, point by point in «Section 8» below. One gap was built (new shops to their first work). What is open is already a launch task: the installed web app and Android on real phones |

Count: 33 works, 5 partial, 1 missing, out of 39 (85% works).

## Section 8, point by point (2026-12-24)

Checked against the code, its tests and the launch log. «Works» means code and tests exist; «open» names the launch task that still has to confirm it.

| Point | State | Evidence |
|---|---|---|
| Customer: first booking, prices, times | works | L05-04, L05-05 |
| Customer: search by place, city and map | open | L05-03, partly checked |
| Customer: turn and waiting, chat, reminder, cancel | works | L05-06 |
| Customer: book again, favourites | works | «احجز تاني» in `CustomerHome.tsx` and the bookings page, `Favorites.tsx` |
| Customer: notifications | open | Web push works. Android notifications wait for the Firebase keys (owner), L05-19 |
| Customer: complaint and review after the service | works | `SupportTickets.tsx`, R25.8; `RatePrompt.tsx`, L05-07 |
| Customer: no internet | open | Offline page and update work (R29.2); a real installed app is L05-18 |
| Barber: desk, walk-in customer, quick sale also offline | works | L05-11, `quick-sale.spec.ts` |
| Barber: no clashing bookings, chairs, staff, services | works | L05-04, L05-10 |
| Barber: closing the day, accounts, credit | works | R12.3, R12.4, `Debts.tsx`, `day-summary.spec.ts` |
| Barber: shop link and QR for the door | works | `DoorQrPoster.tsx`, `door-qr.spec.ts` |
| Barber: training and first setup | works | `GuidedTour.tsx`, `BarberGuide.tsx`, `setup-guide.spec.ts`, L05-09 |
| Growth: first booking of a customer | works | `admin_activity.journey` (3.4) |
| Growth: first work of a shop, and where shops stop | works | Added now: `shop_journey` (`20261223233420_activity_shop_journey.sql`), in the admin card «النشاط والرجوع» |
| Growth: invites by customers and shops | works | R21, `ReferralCard.tsx` |
| Growth: campaigns, store page, web pages | partial | Sources of visits and new shops are counted (3.2). Installs from Google Play stay in Play Console (3.1) |
| Trust: accounts, branches kept apart | works | L03, L05-12 |
| Trust: backup | works | Nightly, and by hand before each production migration |
| Trust: restore drill | works | 2026-12-24, into an isolated database, L06-05. Shop photos are in the nightly backup too |
| Trust: errors and uptime watched | works | Sentry, `uptime.yml`, L06-01, L06-02, L06-04 |
| Trust: speed, phone and computer | open | L04-11 and L04-13 done; the full pass is L05-17 |
| Trust: privacy, deleting an account, support | works | L05-08, R8.12, R24.3 |

## Definitions used by the report

- Only bookings made through احلقلي (`source = 'app'`), without test shops, in the Cairo day they were made. A group is one booking with one final result.
- **Answerable** = accepted by hand + rejected + expired. Automatic accepts, open requests and requests the customer withdrew first are outside it.
- **Cancelled after acceptance** is out of all accepted bookings. **No-show** is out of finished + no-show, so a cancelled booking is not in it.
- **Reply time** runs from the request to the first answer. A proposed time is an answer. Automatic accepts are left out.
- **Early no-show** = recorded before the appointment (or the call) plus the shop's grace minutes.
- **Shops to follow up**: at least 10 bookings, ordered by unanswered + cancelled by the shop. A rejection is an answer and does not count against the shop.
- The log starts when the migration is applied. Older cancellations say «مش معروف»; nothing was filled in.
- When the queue moves inside a worker's tap, an automatic no-show is recorded as the shop's.

## First production numbers (2026-12-22, last 365 days)

54 bookings: 31 finished, 13 expired without an answer (of 50 answerable), 4 no-shows, 4 withdrawn, 1 rejected, 1 still open. Median reply 0.5 minutes. Nobody is stopped by the no-show rule. The report took about 0.15 seconds. The sample is small and the app is still in testing, so do not set limits from it.

## Decisions for the owner

- **D1. Customer no-shows.** Live today since `20261126000000_shop_growth.sql`: 3 in 30 days stop all booking for 7 days. V4 proposes notice, warning, 24 hours, then 7 days, after a period of watching only. Decided by the owner on 2026-12-23: keep the live rule as it is. Look again when there are real customers; production had 4 no-shows in all and nobody stopped.
- **D2. A group is one missed booking.** Decided by the owner on 2026-12-23. `20261222233049_group_one_no_show.sql`: the 3-in-30 stop and the count shops see count bookings, not people. A booking where only some of the people came still counts as one.
- **D3. Early no-shows do not count.** Decided by the owner on 2026-12-23. `20261222235204_early_no_show_not_counted.sql`: a no-show recorded before the appointment (or the call) plus the grace, or without a call, stays on the booking and in the admin report, but not in the 3-in-30 stop or the count shops see. The customer reads that it does not count, and there is nothing to object to. No-shows from before the log (2026-12-22) keep counting.
