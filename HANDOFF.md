# HANDOFF

Where the work stands right now. Read it first, update it last ([AGENTS.md §0](AGENTS.md#0-handoffmd-read-it-first-update-it-last)). Keep it short: **replace** what is out of date, don't prepend dated entries. The history up to 2026-12-21 is in [docs/archive/HANDOFF_HISTORY_2026-12.md](docs/archive/HANDOFF_HISTORY_2026-12.md); after that, history lives in the PRs and in the log of [docs/LAUNCH.md](docs/LAUNCH.md).

Last updated: 2026-12-23 · main `54a2ba5`.

## The goal

Launch Ehlaqly. Launch work follows [docs/LAUNCH.md](docs/LAUNCH.md) (25 / 95 items documented when this was written); requirements stay in [docs/MASTER_REQUIREMENTS.md](docs/MASTER_REQUIREMENTS.md). One phase or part per PR; never push to `main`.

## Where things stand

- #649 admin effective plan limits: production read-only verification found 0 mismatches across 91 shops; codes 1088–1091 each returned 100. No subscription records changed.

- Live on Railway since 2026-12-22: `54a2ba5` (everything on `main` up to #753, with #754 and #755; migrations up to `20261222221639_payment_mail_retry_limit.sql` are on staging and production; roll back to the `528cf2a` deployment). Smoke check passed; the `*.on.aws` address the Meta Pixel calls is allowed since #753.
- New offer (R19.8, #725) is live. It switches by the database clock at the start of 31 December 2026, Cairo time: check the landing, `/barbers` and sign-up that day (server pages can lag 5 to 10 minutes). Production check: 111 subscriptions and 5 invoices unchanged; quotes correct for 110 shops on all six plans.
- Liquid Glass everywhere (phase 01, R3.6 / R6.2, PR #682, contains #657): tokens in `liquid-glass.css`, components in `glass-ui.css`, pointer light in `GlassLight.tsx`. iPhone-style page and highlight slides in `useSlide.ts` and `glass-ui.css`. Language, font, logo and colours unchanged. Migration `20261221233041_glass_default_for_old_saved_look.sql` clears the old automatic «light + pro» look so glass is the real default: applied on staging (6 rows) and production (17 rows) on 2026-12-22. Live check of the public pages passed: light glass by default, no page errors, no sideways scroll. Rules in [الثيم الجلاس](docs/الثيم%20الجلاس.md) section 7. Reviewed on fixture data only; a real iPhone and Android phone are still to check.
- [L07-03](docs/LAUNCH.md#phase-07) Google Play campaign **done** 2026-12-21: #666 (Play button on the landing, `/app`, install cards; `PLAY_URL` in `src/lib/support.ts`), #668 (`PlayBanner` on «حسابي» and the barber desk home) and #669 (cron `ehlaqly-notices` sends scheduled admin notices; `/play` → Play listing) are live on Railway (920c2fc). Migrations on staging and production. The owner-approved notice «احلقلي دلوقتي على Google Play» (link `/play`) went out 23:01 UTC to 670 users (557 customers, 113 barbers), 0 failed.
- Launch tracker: 71 / 95. See the table at the top of [docs/LAUNCH.md](docs/LAUNCH.md).
- Merged and live 2026-12-22: #646, #656, #658, #659, #660, #661, #662, #663, #670, #672, #673, #675, #677, #679. All migrations are on staging and production.
- Open PRs: check `gh pr list`.
- L03-31 done 2026-12-21: no Google data stored beyond `google_place_id`; the live search lists 99 shops and none is a test shop.
- L03-22 done 2026-12-23: the owner set the minimum password length to 6 (`PW_MIN`), the same as Supabase Auth.
- WhatsApp offers (owner 2026-12-22): accepting them is part of the terms. #702 is live and terms version 2026-12 is published, so every account is asked to accept. A campaign goes only to verified phones with `terms_version >= 2026-12`, minus anyone who asked to stop (kept by hand). BeOn template `ehlaqly_google_play_launch` was still pending Meta review; nothing was sent.
- New barber welcome (owner 2026-12-23): `20261223142339_welcome_new_barber.sql` notifies the owner of a first shop in the app and queues one WhatsApp (verified phone, terms 2026-12 or later, within a day). The WhatsApp stays off until Meta approves the BeOn template `ehlaqly_barber_welcome` and Railway production has its number in `BEON_WELCOME_TEMPLATE_ID`.
- Subscription V2 gate stays OFF; #368 deferred.

- Booking Rules V4 (owner brief 2026-12-22): audit in [docs/BOOKING_RULES_V4.md](docs/BOOKING_RULES_V4.md). Part 1 (#720) is merged and live: migration `20261222132146_booking_status_log.sql` (who changed a booking, early no-shows, `admin_booking_quality`) and the new report in admin «الحجوزات». No penalty was added or changed. The report opened signed in as an admin on production on 2026-12-23. Still open: the first real row in `booking_status_log` (0 rows at 00:15 Cairo on 2026-12-23, no booking changed since the release). Part 3 (V4-2b, the customer objects to a no-show): #758 is live: migration `20261222221943_no_show_objections.sql` on staging and production (backup `ehlaqly-20261222-2246` first), Railway production on `057cc387` (roll back to the `54a2ba5a` deployment; the database part can stay). An open or accepted objection leaves the no-show out of the 3-in-30 stop. Not checked signed in on production: the admin list and one real objection. The shop is not told about an objection. Owner decisions D2 and D3 (2026-12-23) are live: a missed group booking counts once (#764, `20261222233049_group_one_no_show.sql`, backup `ehlaqly-20261223-0011`) and a no-show recorded before its time does not count (#770, `20261222235204_early_no_show_not_counted.sql`, backup `ehlaqly-20261223-0023`); production runs `971e084b`. To undo either rule add a migration with the older function versions: redeploying an older build does not change them.
- Booking Rules V4 part 2 (#742, assisted sign-up, V4 6.3 to 6.6) is live: migration `20261222141023_assisted_signup_handover.sql` on staging and production (backup `ehlaqly-20261222-2152` first), Railway production on `69037f86` (also carries #744; roll back to the `d85821e5` deployment, where the old screen cannot save a shop because consent is required). Seen signed in as an admin on production: the card, the 30-day counts (110 new shops, 0 saved by the team) and the consent field. Still open: save, invite and claim one shop through the screens.

## Waiting on another phase

| Requirement / item | Waits for |
| --- | --- |
| Issue #368 | Subscription V2 catalog and checkout readiness plus explicit commercial approval. |
| R9.5 / R26.3 | Owner access to Google/Supabase identity settings and admin MFA enrollment. |
| R27.8 / R30.1 / R31.2 | Staging acceptance, backup/restore and rollback readiness, and owner release approval. |
| Supabase dashboard: Auth rate limits, leaked-password protection, Advisors | The owner signing in to the Supabase dashboard (deferred 2026-12-21). |
| Sentry: «Prevent Storing of IP Addresses» (L03-30) | The owner turning it on in the Sentry project's Security & Privacy settings. |
| Enforcing CSP | About a week from 2026-12-22 of `csp report-only:` lines in the Railway logs reviewed. Nonce CSP stays deferred. |
| Admin Dashboard 3.0 A3.6 / A3.7 | Owner money rules. |
| Barber Smart Home F | Signed-in and device acceptance ([plan](docs/archive/BARBER_SMART_HOME_PLAN.md)). |

## Files involved

- Trackers: [docs/LAUNCH.md](docs/LAUNCH.md), [docs/MASTER_REQUIREMENTS.md](docs/MASTER_REQUIREMENTS.md), [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) (owner decisions, conflicts), this file.
- Records: [docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md), [BUG_REPORT.md](BUG_REPORT.md), [TESTING_REPORT.md](TESTING_REPORT.md).
- Map of every doc: [docs/README.md](docs/README.md).

## What changed (this round)

- **2026-12-22, L05-09 open a shop checked on staging** (rolled back): register, auto-approval, hours, prices, chairs, photos, strangers refused, no Gmail refused. The owner chose to enforce the phone in the database: `20261222140537_phone_before_shop.sql` (`has_linked_phone`, hint `phone_required`, also on a chair insert).
- **2026-12-22, L05-13 plan payment journey checked on staging:** grace, lock, 7 temporary days once, admin confirm then active, in one rolled-back transaction with the owner's and the admin's rights. #719 (barber home and marketing) is live on production (`75c17b7`); not yet reviewed signed in as a real owner.
- **2026-12-22, barber home, sidebar and marketing (owner request, Smart Home F), branch `claude/barber-home-sidebar-marketing`:** «ملخص النهارده» now opens with today's date (Cairo), a «مبيعات النهارده» card (total, invoices, average; `shop_dashboard.sales`, scoped by the server per role; shown to roles with pos, accounts or report), a done-vs-queue progress bar, tinted metric tiles and a chair strip (free / cutting / waiting / closed). Marketing (MEDIA ZONE) became its own desk tab `marketing`: «سوّق لمحلك» in the computer sidebar, a quick action and a card on the home, and a row in «المزيد» (it was a closed disclosure there). Same rule as before: owners only, never in the iOS app. `MarketingCatalog` redesigned (hero, three steps, social/bundle switch, package cards, coloured order states), same RPCs and logic. Computer sidebar: icon chips, hover, a clear active state (`desk/desk-side.css`); the phone bottom bar is unchanged. No migration. New e2e `e2e/barber-home-marketing.spec.ts` (owner at 375 and 1440 px; a barber sees no marketing entry). Not checked: signed in on staging, and on real phones.
- **2026-12-22, PR #692 merged (`8039d8f`) and live (Admin 3.0 A3.5):** the admin «ضيف محل لحلاق» form lost earlier fields when edits came fast, because its handlers built on an old copy of the state. This was the intermittent failure in `e2e/admin-shop-drafts.spec.ts`. No migration. Railway production is on `8039d8f` since 03:42 UTC, which also carries #693 (roll back to `6a9daf8`). Public pages and `/api/health` answer 200. Still to check signed in as admin: fill the form fast and save.
- Google login visibility fix on `fix/google-login-visibility`: show Google while provider settings load or fail, and respect an explicit disabled setting. Supabase production reported Google enabled on 2026-12-22; the live button appeared after loading. TypeScript, production build and 992 tests passed locally (Vitest timeout raised to 20s on Windows). Await PR CI and deployment.

- Docs cleanup: 31 finished plans, reports and old prompts moved to [docs/archive/](docs/archive/); this file cut from 104 KB to the current state; agents now update one launch tracker, not five.
- **2026-12-22, PR #667 merged (`920c2fc1`) and live (R22.13–R22.15):** barber login without «دخول سريع»; settings «نوع الحساب» (`set_my_account_type`, migration `20261221223651`, applied on staging then production; authenticated yes, anon no); settings «طريقة العرض» computer/phone, phone view framed at `/phone` (headers now `frame-ancestors 'self'` + `X-Frame-Options: SAMEORIGIN`, owner approved). Railway active deployment is #667; live check: `/api/health` ok, `/phone` 200, barber login has no «دخول سريع» after a reload (installed apps may show the old build until the service worker updates). Not checked: switching account type on a real account.
- **2026-12-22, central appearance AC-01 (#656) merged, flag not activated:** the admin can set one theme/style for everyone through `admin_set_flag` / `app_flags`; no schema change. AC-02 to AC-07 are not implemented; no live restrictions.
- **2026-12-22, PR #673 merged and live (R25.1, R25.8):** `AdminTemplates.tsx` edits the CRM WhatsApp templates (`shops.edit`) and the support desk's ready replies (`support.tickets`) through the existing save RPCs. No migration. The list is saved whole, so with two editors open the last save wins. Still to check signed in: «عدّل رسايل واتساب» and «عدّل الردود الجاهزة» live.
- **2026-12-22, sign-up source for the admin (R25.2), PR #685 merged (`88f8fa52`) and live:** migration `20261222000508_admin_signup_sources.sql` adds `admin_signup_sources(from, to)` (new shops per source and campaign, `stats` permission) and puts `signup_source` in `admin_shop_detail`. Shown on the admin home and in the shop's details. The migration is on staging and production (backup run 50931994421 first). On production none of the 107 shops created since 2026-11-01 has a saved source, so the list shows only «مش معروف» until shops arrive through links with `utm_source`. Still to check signed in as an admin.
- **2026-12-22, CSV export for the booking log and the CRM (Admin 2.0 §10, §16), PR #700 merged and live:** «صدّر CSV» exports what the filters show. The booking log reads every page (50 at a time, newest 5000 at most, and says so when it stops there); the CRM file has the owner's phone and the last contact. No migration. Still to check signed in: open both files in Excel.
- **2026-12-22, one follow-up owner for several shops (Admin 2.0 §10), PR #707 merged (`59879e5`) and live:** tick shops in the CRM table and assign them at once. Migration `20261222041233_admin_crm_assign.sql` adds `admin_crm_assign` (`shops.edit`, changes only the owner); on staging and production (backup run 50972401847 first). Still to check signed in.
- **2026-12-22, bookings calendar (Admin 2.0 §16), PR #722 merged (`ef702b7`) and live:** `AdminBookingCalendar.tsx` shows a month of bookings by the day they were made, from `admin_booking_report`; a day opens in the log. No migration. Checked signed in on the live site.
- **2026-12-22, dashboard period cards (A3.10), PR #732 merged and live on `74b2bc1`:** the admin home shows the cards that follow the chosen period first, customers lead with the new ones, and the rest are marked «دلوقتي». A card order saved on a device stays. No migration.
- **2026-12-23, how far a scheduled notice got (Admin 2.0 §19), PR #748 merged (`67c9ee6b`) and live:** «الإشعارات المجدولة» shows reached a device / no registered device / failed / waiting per notice. Migration `20261222215417_admin_notice_delivery.sql` (`notifications.notice_id`, `reached_at`, `push_reached` for the server only) is on staging and production (backup run 51184664762 first). Railway production is on `528cf2ac`, which also carries #749 and #750 (roll back to the `69037f86` deployment; the migration can stay). Public pages and `/api/health` answer 200. Not checked: the screen signed in, and a real notice. Notices sent before it show no numbers, numbers go when rows are pruned after 90 days, and opens are not tracked.
- **2026-12-23, adjustable alerts on the admin home (V4 3.9), #762 live:** each «مهام عاجلة» number alerts from a limit the platform team sets (default 1, 0 = off), and what alerts comes first. Migration `20261222232636_admin_ops_alerts.sql` is on staging and production (backup run `51199776713` first); production ran `ba22b114` (roll back to the `057cc387` deployment; the database part can stay). Not checked yet: changing a limit signed in as a real admin.
- **2026-12-23, sign-in code counts for the admin (V4 3.8), branch `feat/admin-otp-usage`, not merged:** «أكواد التحقق» on the admin home shows codes asked for, used and not sent. Migration `20261223150226_otp_usage_daily.sql` (`otp_codes.failed_at`, `otp_daily`, a trigger on `otp_codes`, `admin_otp_usage`) is not applied anywhere yet. Counting starts when it is applied; until then the card is hidden and sign-in works as before.

## What failed and why

- Nothing open. (Earlier failures are in the history file.)

## Next step

1. Check the glass screens and the slides on a real iPhone and Android phone, signed in as customer, barber and admin (L05-17).
2. Read `csp report-only:` in the Railway logs for a week, then propose enforcing it.
3. Started 2026-12-22 (booking, invoice and review done; next: reminders, other shop roles, admin team roles, plan payment). Launch phase 05: signed-in user journeys on Staging (customer, barber, admin), including signing up again with the same Google account after deleting one (#356 was closed by #570; this checks it end to end).
4. The owner: the Supabase dashboard items in the table above.
