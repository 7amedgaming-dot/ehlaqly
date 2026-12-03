# Master requirements register

Source: the owner's master plan `Ehlaqly_Master_Plan.md` (15 phases, sections 3–31), handed over on 2026-12-01.
This file is step 1 of the plan's «القسم الرابع»: an audit of the code as it is on `main` at `f4b84d4`, and a numbered register.
No app code, database or migration was changed for this step.

> **Staging is the very last item of every plan** (owner's decision, 2026-12-02): a staging environment, backups with a tested restore, and the rollback plan come after all the other work, right before launch. Until then all work goes straight to `main` with DB tests.

Read it together with:
- [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md): the order of work, and what the owner must decide first.
- [`PROGRESS_TRACKER.md`](PROGRESS_TRACKER.md): one line per phase.

## ⚠️ Read first

1. **Feature freeze: lifted for this plan** by #105 (merged 2026-12-01, approved by Maher). Work outside the plan still follows `AGENTS.md` §0. See conflict **C-00**.
2. **Owner decisions.** For every conflict below, the plan wins (#105). C-09 has a narrower owner decision. The state of each is in [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md), "Decisions". No requirement is Blocked on a decision any more.
3. **Security first.** S-01 … S-04 are fixed. S-06 (admin 2FA, audit log) is built (phase 15); 2FA waits for the owner to enroll and turn it on. S-05 (staging) is moved to the very end, before launch (owner's decision, 2026-12-02): phases 09 – 12 go on without it.

## How to read the register

- **ID**: `R<plan section>.<n>`. Example: R10.4 is the 4th requirement from plan section 10. IDs never change. A dropped requirement is marked, not deleted.
- **Phase**: the plan's phase prompt (01–15) that builds it.
- **Today**: what the code does now.
  - **Exists**: built and on `main`.
  - **Partial**: some of it is built. The gap is named.
  - **Missing**: no code found. The evidence is the search that found nothing.
  - **Conflict**: the plan asks for something different from a live rule. See the C-number.
- **Status**: a checklist.
  - **✅ Done**: built on `main`, matches the plan, and has tests where it holds a rule.
  - **⬜ To do**: partly built or missing. The «Today» column names the gap.
  - **⛔ Blocked**: needs something outside the code (an owner account, staging). Named in «Today».
- **Evidence**: `file:line` or a migration name. For a function that later migrations redefine, the migration named is the live version (from `node scripts/db-map.cjs NAME`).

Every Pending item that is a new feature is also held by the freeze (C-00). The Status column shows only the most specific reason.

---

## 3. Design and identity — Phase 01

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R3.1 | Keep the logo and the blue / navy / white identity | Exists | ✅ Done | `src/components/Logo.tsx`, colour tokens on `:root` in `src/app/globals.css` |
| R3.2 | Keep the header height, but make the logo and name smaller | Done: same header height (44 px touch area); the logo mark 30 px (was 34) and the name 22 px (was 26) | ✅ Done | `src/components/HomeLogo.tsx`, `.home-logo-*` in `src/app/globals.css` |
| R3.3 | Remove the settings icon from the header; move sign-out and notifications to «المزيد» | Done: no gear in the header; «الإعدادات والإشعارات» and «خروج» in the barber «المزيد», settings in the customer «حسابي» | ✅ Done | `src/components/HeaderTools.tsx`, `src/app/barber/page.tsx` |
| R3.4 | One set of design tokens and shared components (fonts, buttons, icons, cards, radii, spacing) | Done: one scale for corners, spacing, type and tap size on `:root` (`--r-*`, `--s-*`, `--fs-*`, `--tap`) used by the core classes; shared `Button`, `Card`, `Field`, `Loading`, `Empty`, `ErrorNote`, `Loaded` / `useLoad` in one file; one icon set | ✅ Done | `src/components/ui.tsx`; `src/app/globals.css` (tokens) |
| R3.5 | Arabic and English, RTL / LTR | Done: every client screen goes through `t()` (a codemod wrapped about 2,000 texts); English for every string, area, service, payment method and day; numbers, dates and hours follow the language (`uiLocale`, `hourWords`); `<html lang dir>` flips RTL / LTR. Two tests keep it: no Arabic JSX text outside `t()`, and an English line for every `t()` text. The legal and SEO server pages (`/terms`, `/privacy`, `/barbers`, `/area/*`) stay Arabic by design | ✅ Done | `src/lib/i18n.ts`, `src/lib/i18n-en.ts`, `src/lib/i18n-coverage.test.ts` |
| R3.6 | Dark mode follows the device | Exists: `theme: 'system'` default | ✅ Done | `src/lib/prefs.ts:7,28`, `src/app/globals.css:21` |
| R3.7 | Text size small / medium / large | Exists (sm / md / lg / xl) | ✅ Done | `src/lib/prefs.ts:10` |
| R3.8 | Responsive on phone, tablet and computer; safe areas; navigation never covers content | Done: checked at 360, 768 and 1280 px (no sideways overflow on home, login, settings, bookings, account, shop page); safe-area insets on the frame and both bottom bars; content padded above the bars; the load-error bar sits above the bar | ✅ Done | `src/app/globals.css` (`.c-main`, `.c-pad`, `.ui-load-err`), `src/app/barber/barber.css` |
| R3.9 | Loading, empty and error states on every screen | Done: one loading spinner, empty state and error note with «جرّب تاني»; a failed load no longer looks empty («مفيش مصاريف») or loads forever: `softFail` / `loadFailed` show one error bar app-wide with a retry (37 lists and the desk, invite, offers and team panels) | ✅ Done | `src/components/ui.tsx` (`Loading`, `Empty`, `ErrorNote`, `LoadErrorHost`) |
| R3.10 | Accessibility and keyboard use | Done: «تخطّى للمحتوى» skip link to `<main id="main">`; the confirm sheet keeps Tab inside it, closes on Esc and returns focus; every text field, icon button and image has a name (58 placeholder-only fields got `aria-label`); `:focus-visible` ring; reduced motion respected. A test keeps the rules | ✅ Done | `src/lib/a11y.test.ts`, `src/components/Dialogs.tsx`, `src/components/ui.tsx` (`SkipLink`) |

## 4. Home visits removed — Phase 01

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R4.1 | No home-visit screens, routes or navigation | Exists: removed on 2026-11-30 | ✅ Done | commit `61d4568`; `/visit` → `/bookings` in `next.config.ts` |
| R4.2 | The server refuses new home-visit requests | Exists: every `home_*` RPC is closed to browser roles | ✅ Done | migration `20261212000123_home_visits_off` |
| R4.3 | Keep historical rows; don't drop tables | Exists: tables and rows kept | ✅ Done | `20261212000123_home_visits_off` header |
| R4.4 | No home-visit leftovers in notifications, admin, translations and content | Done: no home-visit screen, setting or notification switch is left; «في البيت» stays only as the label of old receipts, and `home_default_price` / old rows are kept as history (R4.3) | ✅ Done | `src/lib/prefs.ts` (no `home` topic), `PICK_SOURCES` in `src/components/barber/ReceiptDesk.tsx` |

## 5. Official plans — Phase 02 (and 12)

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R5.1 | Four plans: System 150 / Basic 500 / Pro 1,000 / Business 5,000 EGP a month | Done: `system` row added; `start` / `pro` / `chain` renamed الأساسي / الاحترافي / بيزنس (keys kept) | ✅ Done | migration `20261212000127_plans_v2_system_tier`; DB test «phase 02» |
| R5.2 | Yearly = 10 × monthly | Exists | ✅ Done | `plan_quote` (`20261204000000_fixed_plan_prices.sql:9`) |
| R5.3 | Limits per plan: workers, chairs, accepted platform requests a month | Done: `plans.max_staff`, `max_chairs` (5 / – / 15 / 50) enforced by trigger `chairs_plan_limits` (hint `plan_limit`); `monthly_tickets` as before | ✅ Done | `20261212000127_plans_v2_system_tier`; DB test |
| R5.4 | New «System» tier: internal desk only, hidden from customers, no platform requests, no referral rewards, no public offer | Done: `public_listing`, `referral_rewards`, `public_offer` are false; `shop_listed()` hides it from `nearby_shops` and `shop_public`, `shop_bookable()` refuses bookings, and it can't be picked on the trial | ✅ Done | `20261212000127_plans_v2_system_tier`; DB test |
| R5.5 | Basic: platform visibility and manual accept only; no money system, staff, stock or chairs | Done (C-02 by the plan): Basic opens only `requests` and `stats`; expenses and manual receipts are refused on Basic (trigger `money_guard`, hint `plan_feature`), so the desk hides «زبون دخل» and the expenses; one linked person (the owner, `max_staff` 1); no stock, POS or queue screens; auto-accept refused and switched off when a shop moves to Basic. Chairs stay open because appointment slots are capped by chair count. Old rows are kept | ✅ Done | `20261212000230_plan_features_entitlements.sql`; DB tests «phase 02: one entitlements system», «tier desks» |
| R5.6 | Pro: full system, manual or auto accept | Exists as tier 2 `pro` | ✅ Done | `shops.auto_accept` (`20261118000000_tiers`) |
| R5.7 | Business: everything in Pro; one branch included; extra branches 1,000 / 10,000 EGP each | Done: Business has every Pro feature plus `custom` and `branches`; the main shop is the included branch; each extra branch costs `plans.branch_usd` (20 USD = 1,000 EGP a month at the fixed 50, a year = 10 months = 10,000), billed with R20.1 | ✅ Done | `plans.features` (`…230`), `plans.branch_usd` (`20261212000236_branches_billing.sql`); DB test R20.1 |
| R5.8 | One server-side entitlements system (not just hidden buttons) | Done: `plans.features` lists what each plan opens; `shop_has` / `require_feature` (hint `plan_feature`) check it, and `require_tier` (about 50 callers and triggers) now reads the same list; the desk loads it with `shop_entitlements` and `deskAllows` follows it; the admin edits it per plan («أسعار وحدود الباقات», `admin_set_plan_features`, audited) | ✅ Done | `20261212000230_plan_features_entitlements.sql`; `src/lib/desk-access.ts` (+ test); `src/components/AdminPlans.tsx` |
| R5.9 | Keep old plan ids and subscriptions; rename everywhere | Done for keys, plan cards and the admin list; some code comments still use the old names | ✅ Done | `src/lib/catalog.ts`, `src/lib/plans.ts` |
| R5.10 | Prices, limits and features managed without code changes | Done: the admin edits price, monthly customers, first-month discount, and worker / chair limits per plan in «أسعار وحدود الباقات»; no code change needed | ✅ Done | `src/components/AdminPlans.tsx` (`admin_set_plan`, `admin_set_plan_limits`) |
| R5.11 | Lucide icons and colours per plan | Done: an icon per plan (`plans.icon`) and a colour per plan (`plans.color`, set by the admin) on the plan cards and the admin list; brand colours unchanged | ✅ Done | `plans.color` (`20261212000230_plan_features_entitlements.sql`); `src/components/barber/Subscribe.tsx`, `src/app/globals.css` (`--plan`) |

## 6. Navigation — Phase 02

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R6.1 | Barber navigation per plan (System / Basic / Pro & Business) as the plan lists | Done: System السيستم · بيع · المزيد; Basic الطلبات · سجل الطلبات · المزيد; Pro / Business الطلبات · الدور · بيع · سيستم المحل · المزيد | ✅ Done | `deskNav` in `src/lib/desk-access.ts`; unit tests |
| R6.2 | Floating glassmorphism bar, clear labels, highlight «بيع», the active page and the request count | Done: on phones the bar floats off the edges (glass, rounded, shadow); «بيع» is the raised button in the middle; the active page is lit and marked `aria-current`; the request count shows on «الطلبات» and is read out to screen readers | ✅ Done | `src/app/barber/page.tsx` (`DeskNav`), `src/app/barber/barber.css` |
| R6.3 | Sidebar on computers | Done: from 1024 px the bar becomes a sticky sidebar on the start side with every section («كل الأقسام»), so «المزيد» isn't needed there | ✅ Done | `src/app/barber/barber.css` (`@media (min-width: 64rem)`), `DeskNav` |
| R6.4 | Remember the last page, scroll position and drafts | Done: the last page per shop (existing); each desk page keeps its scroll position for the visit (`scrollMemory`); unsaved offer, expense and account-expense fields stay on the device until saved (`useDraft`) | ✅ Done | `src/components/ui.tsx` (`useDraft`, `scrollMemory`), `src/app/barber/page.tsx` |
| R6.5 | Branch management only inside the system | Done: branches are opened, paid, paused, archived and moved only from the owner's system desk («الاشتراك» → «الفروع», «كل الفروع النهارده», «نقل بين الفروع»); every branch function needs the owner (`require_owner`) and customers never see it | ✅ Done | R20.1 – R20.3 (`…236`, `…237`, `…238`), `Branches.tsx` |

## 7. Barber home and dashboard — Phase 03

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R7.1 | Start page per plan (Basic: requests; Pro: last page; Business: last branch; System: system) | Done; the desk opens the last shop or branch picked on the device (`ehlaqly:desk-shop`, R20.1) | ✅ Done | `deskStart` in `src/lib/desk-access.ts`; unit tests |
| R7.2 | Numbers only, no charts, for day / week / month / year / custom, with the previous period | Done: «الأرقام» on the home: النهارده / آخر 7 أيام / الشهر ده / السنة دي / مدة تختارها, each card with the change from the period before (same days of the last month / year, else the same number of days right before) | ✅ Done | `shop_home_numbers`, `home_prev_period` (`20261212000144_barber_home_numbers`); `HomeNumbersCard` in `src/components/barber/Dashboard.tsx`; DB + unit tests |
| R7.3 | Sales of services, products and drinks; expenses, profit, debts, cash | Done: sales, services, products, drinks, customers, cash and «الآجل على الزباين» (credit invoices still unpaid at the period's end, compared with the period before); expenses and profit for the owner only | ✅ Done | `home_period_numbers` (`20261212000232_desk_booking_and_home.sql`); DB test «phase 03: the barber home» |
| R7.4 | Shortcuts: add invoice, expense, booking | Done: «فاتورة جديدة», «مصروف جديد» (owner) and «حجز جديد»: name, phone, services, now (joins the queue) or a half-hour slot (refused when every chair holds it, hint `slot_full`); the draft stays on the device. Manual bookings and walk-ins never count on the plan (R10.16), so `shop_add_walk_in` no longer calls `take_tickets` | ✅ Done | `shop_desk_book`, `shop_add_walk_in` (`20261212000232_desk_booking_and_home.sql`); `src/components/barber/DeskBooking.tsx` |
| R7.5 | Reorder / hide cards per user and permission | Done: each person hides and orders their own home cards per shop («الكروت»: on / off and up / down, `shop_home_cards_order_set`); expenses / profit only reach the owner | ✅ Done | `shop_home_prefs.card_order`, `shop_home_status` (`20261212000232_desk_booking_and_home.sql`); `src/components/barber/home-lib.ts` (+ test) |
| R7.6 | Auto refresh | Exists: polling | ✅ Done | `src/lib/poll.ts` |
| R7.7 | Foldable setup steps that save progress and disappear when done | Exists | ✅ Done | `src/components/barber/ShopSetup.tsx`, `shop-setup.ts` |
| R7.8 | Small warning near subscription end | Done: a small banner on the desk head from 7 days left, stronger at 3 and on the last day (plan or free month), with «جدّد» | ✅ Done | `shop_home_status.sub` (`20261212000144_barber_home_numbers`); `subBanner` in `src/components/barber/home-lib.ts` |
| R7.9 | Show why the shop is hidden; keep visibility separate from the subscription | Done: «المحل مش ظاهر للزباين» lists each reason on its own line (held / name / location / phone / review / subscription / plan / deleted) | ✅ Done | `shop_home_status.hidden_reasons` (`20261212000144_barber_home_numbers`); `hiddenMessage` in `src/components/barber/shop-approval.ts` |

## 8. More and settings — Phase 04

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R8.1 | Vertical «المزيد» list with icons, shop photo and name, search, shortcuts, custom order | Exists: vertical list with icons, the shop's first photo and name on top, a search box (Arabic spelling variants), «رتّب القائمة» (up / down, reset) saved in the person's settings (`prefs.more`, synced), and a «الإعدادات والإشعارات» shortcut | ✅ Done | `src/components/barber/MoreList.tsx`; `src/lib/more-order.ts` + test; migration `20261212000136_settings_tone_more_order`; DB test |
| R8.2 | Owner and shop data on one screen; edit name, address, photos, cover and their order | Done: «بيانات المحل» shows the owner's card (name, photo, bio) with the shop's contact, name, address, logo and photos; the first photo is the cover, «خليها الغلاف» and the arrows reorder them (`shop_set_photos` keeps the order) | ✅ Done | `ShopEditor.tsx` (cover and order), `src/app/barber/page.tsx` (owner card in «بيانات المحل») |
| R8.3 | Preview and share the shop (public plans only) | Exists | ✅ Done | `src/components/barber/ShareShop.tsx`, `20261212000107_shop_preview` |
| R8.4 | Change phone and e-mail after a check | Exists | ✅ Done | `src/app/api/phone/link/route.ts`, `src/app/api/email/start/route.ts` |
| R8.5 | Shop logo on the system and on invoices | Exists: «لوجو المحل» in «بيانات المحل» (owner uploads a PNG, keeps transparency, or removes it); shown next to the shop name at the top of the desk and on top of every invoice | ✅ Done | migration `20261212000138_shop_logo` (`shops.logo_url`, `shop_set_logo`); `src/components/barber/LogoEditor.tsx`, `shop-logo.tsx`, `Invoice.tsx`; DB test |
| R8.6 | Customise cards and navigation without changing brand colours; synced per user; reset | Done: home cards per person (order / hide, R7.5), «المزيد» order (R8.1), and now the bottom bar: in «رتّب القائمة» the person pins up to 4 sections (+) or takes them off, «رجّع الشريط الأصلي» resets; saved as `prefs.bar` on the account (`settings_save` checks it) and limited to sections their plan and role open (`pinNav`); colours never change | ✅ Done | `20261212000239_phase_04_more_settings.sql`, `src/lib/desk-access.ts` (`pinNav`) + test, `MoreList.tsx`; DB test R8.6 |
| R8.7 | Remove the duplicate «change plan» entry; keep it in subscriptions | Exists: the separate «غيّر نوع محلك» box under the plan screen is gone; the free switch during the trial («جرّب … ببلاش», `shop_choose_tier`) now lives inside the one plan picker in «الاشتراك» | ✅ Done | `src/components/barber/Subscribe.tsx` |
| R8.8 | Notifications: bookings, system, subscriptions; sound on/off; pick types; push; no quiet hours | Exists: per-type switches and push (existing); sound on / off now really silences the desk's new-request ring (it rang regardless before); a sound choice «جرس / نغمة / تنبيه قصير» with a preview; vibration on / off honoured; no quiet hours | ✅ Done | `src/app/settings/page.tsx`; `src/lib/sound.ts`; `src/lib/prefs.ts` (`tone`); migration `20261212000136_settings_tone_more_order` |
| R8.9 | Small «محتاج مساعدة؟» next to «تابعنا», opening WhatsApp / e-mail / chatbot / guide / videos | Done: the button opens WhatsApp, e-mail, the FAQ bot, the guide and «فيديوهات الشرح», which the admin sets in «المساعدة» (`admin_set_help_videos`: up to 20, https links on YouTube / Facebook / TikTok / Drive only) | ✅ Done | `FollowUs.tsx`, `AdminHelp.tsx` (`AdminHelpVideos`), `20261212000239_phase_04_more_settings.sql`; DB test R8.9 |
| R8.10 | Devices and sessions list; sign out one device | Exists: «الأجهزة اللي داخلة على حسابك» lists every signed-in device (from Supabase `auth.sessions`: device name from the user agent, last use, IP; this device marked) with «اخرج منه» for any other. Limit: Supabase access tokens are JWTs checked by signature, so a signed-out device can't refresh but what it has open keeps working until its token expires (up to 1 hour). Not checked against the live database yet: needs `postgres` to keep DELETE on `auth.sessions` | ✅ Done | migration `20261212000145_devices_data_export` (`my_sessions`, `sign_out_session`); `src/components/MyDevices.tsx`; `src/lib/device-name.ts` + test; DB test |
| R8.11 | Export my data | Exists: «نزّل بياناتي» downloads one JSON file at once (profile, settings, bookings, reviews written, favourites, last 200 notifications; for an owner, their shops and احلقلي's plan invoices). Barber and customer account screens | ✅ Done | migration `20261212000145_devices_data_export` (`export_my_data`); `src/components/MyDevices.tsx`; DB test |
| R8.12 | Delete account with confirmation, review and a recovery period | Done (C-11 resolved by the plan): a barber or owner opens «مسح الحساب», sees what would happen (`account_deletion_status`: shops and branches with live bookings and staff, other shops, own bookings, a payment under review), types «امسح حسابي» (`account_deletion_start`) and has 30 days to withdraw (`account_deletion_cancel`); then the minute cron deletes it like the admin (`account_deletions_due` / `account_delete_due` → `account_delete_now`, login banned and photos removed by `src/lib/server/account-delete.ts`). Customers still delete at once | ✅ Done | `20261212000239_phase_04_more_settings.sql`, `src/app/delete-account/page.tsx`, `src/lib/server/account-delete.ts` + test; DB test R8.12 |

## 9. Sign-up and shop setup — Phase 05

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R9.1 | Barber signs in by phone, Google or e-mail; phone with OTP or password | Exists | ✅ Done | `src/app/api/signin/route.ts`, `src/app/api/otp/send/route.ts`, `src/lib/sign-in-options.ts` |
| R9.2 | One page for sign-in and sign-up that never reveals whether an account exists | Done: sign-in, reset and sign-up answer the same for both cases; a phone sign-up says «already has an account» only after the code proves the number; an e-mail sign-up for a taken address answers like a new one and mails the owner. Linking a phone / e-mail in «حسابي» (signed in only) still says «taken». With codes off (`PHONE_CHECK=off`) a phone sign-up can't avoid it | ✅ Done | `src/app/api/otp/send/route.ts`, `src/app/api/account/route.ts`, `src/app/api/email-account/route.ts`, `src/app/api/verify/start/route.ts`; tests in `src/lib/auth-methods.test.ts` |
| R9.3 | Guests can browse the plans | Exists | ✅ Done | `plans_public` (`20261125000000_launch_pricing`); `src/components/Landing.tsx` |
| R9.4 | Link sign-in methods after a check; recover by a checked phone or e-mail; block take-over | Exists; S-01 … S-03 fixed (atomic tries, limits on every code check, 3 tries a day) | ✅ Done | #101, #106; `src/lib/server/otp.ts` |
| R9.5 | Ehlaqly name and logo on Google sign-in; own auth domain; safe redirect URLs | Missing / not checked: settings live in Google Cloud and Supabase, not in the repo | ⬜ To do | `src/app/auth/callback/page.tsx` |
| R9.6 | Quick sign-up: shop name + phone, then plan, then finish later with autosave | Done: «افتح محلك» asks only the shop name, phone and place (the barber's name comes from the account), kept as a draft on the device while typed (`useDraft`); then the plan for the free period (`shop_choose_tier`, or «بعدين»); photos, services, hours and team are finished later from the desk's setup checklist (`shop_setup_get`) | ✅ Done | migration `20261212000113_easy_barber_signup`; `RegisterShop` in `src/app/barber/page.tsx` |
| R9.7 | Address by map, GPS or by hand | Exists | ✅ Done | `src/components/barber/ShopLocation.tsx` |
| R9.8 | Photos optional; no documents; accept policies before the account is made | Done: a «موافق على الشروط وسياسة الخصوصية» tick before every new account (phone, e-mail, quick entry, first Google account); the server refuses a sign-up without it; `profiles.terms_version` / `terms_accepted_at` record it | ✅ Done | migration `terms_consent`; `src/lib/terms.ts`, `src/components/TermsCheck.tsx` |
| R9.9 | Shops that qualify show up on their own after activation, even if unfinished, with a note to the owner | Exists | ✅ Done | migration `20261212000115_auto_approve_shops` |
| R9.10 | No booking without a valid price or time | Done (the plan wins over the earlier «skip the services» decision): `book` refuses a person with no service (hint `service_needed`) or a service with no price or length (hint `service_unpriced`); the booking screen shows only priced services and needs one per person; appointments still need a valid time (30 min – 14 days) | ✅ Done | `20261212000240_phase_05_onboarding.sql`, `LiveShop.tsx`; DB tests R9.10 |
| R9.11 | System plan never shown to customers | Done: `shop_listed()` is false for System, so it is left out of `nearby_shops` and its shop page is a preview | ✅ Done | `20261212000127_plans_v2_system_tier` |
| R9.12 | Admin review: hold / refuse with a reason, re-submit, notify | Done: the team holds or refuses a shop with a reason (`admin_review_shop`); the owner gets a notification, sees the reason on the desk, fixes the shop and sends it back (`shop_resubmit`, admins notified); re-submitted shops come first in the pending list; activating clears it | ✅ Done | migration `shop_review_reason`; `src/components/AdminReviewShop.tsx`, `src/components/AdminPendingShops.tsx`, `src/components/barber/ShopReview.tsx` |
| R9.13 | Ready-made services (edit / delete / add), owner sets price and length | Exists | ✅ Done | migrations `20261201000000_custom_services`, `20261212000108_service_durations` |
| R9.14 | Opening hours, several breaks, holidays, manual changes for special days | Done: on top of the weekly hours and breaks, the owner adds a holiday or other hours for a day or a range (up to 60 days); `shop_open_at` follows them, so the booking screen and the appointment guard do; a «now» request on a holiday is refused; the shop page shows the next ones | ✅ Done | migrations `20261129000000_bookings_hours`, `20261212000109_shop_breaks`, `shop_special_days`; `src/components/barber/SpecialDaysEditor.tsx` |
| R9.15 | Ready product and drink lists | Done: «من قايمة جاهزة» in products and drinks: a list kept in the database (`item_presets`, 14 products, 11 drinks, Arabic and English); the owner writes a price for what the shop sells and adds them at once (`item_presets_add`, names already there skipped, price above 0) | ✅ Done | `20261212000240_phase_05_onboarding.sql`, `PresetPicker` in `Catalog.tsx`; DB test R9.15 |
| R9.16 | Excel import for services, products and workers, with a preview | Done: «استيراد من Excel» on services, products, drinks and the team: an .xlsx or CSV (read in the browser, no new dependency), a preview with every bad row marked and skipped, then each good row is saved through the same RPC as the screen (all database rules apply); a starter file per list | ✅ Done | `src/lib/sheet-import.ts` (+ test), `src/components/barber/SheetImport.tsx` |
| R9.17 | Skippable, repeatable guided tour | Done: «جولة سريعة» opens each part of the desk in turn (only the parts the plan shows); it starts once per device for the owner, «تخطّي الجولة» ends it, and «ابدأ الجولة» in «المحل» runs it again | ✅ Done | `src/components/barber/GuidedTour.tsx`, `src/components/barber/BarberGuide.tsx` |

## 10. Requests and bookings — Phase 06

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R10.1 | Book a set time or the nearest turn / slot | Exists | ✅ Done | migrations `20261119000000_appointments`, `20261212000103_appointment_length` |
| R10.2 | A chosen barber or any free one | Exists (`preferred_chair_id`) | ✅ Done | `20261116000000_billing.sql:243` |
| R10.3 | Several people and services; a service and barber per person | Production Verified: individual services and optional barber, with appointment conflict checks and atomic group submissions | ✅ Done | PR #169 `e8db0dc`, migration 243, 475 local tests, group booking browser fixture and Railway 8256168610 smoke checks |
| R10.4 | Booking window set by the shop | Done: each shop sets the earliest booking (15 min – 12 h ahead) and how far ahead (1 – 60 days); `book` and `shop_slots` follow it, the day picker shows the shop's days | ✅ Done | `20261212000152_shop_booking_window`; `BookWindowEditor.tsx`; DB test «review fixes» |
| R10.5 | Capacity from chairs, no overlap | Exists | ✅ Done | `20261212000109_shop_breaks.sql:67-76` |
| R10.6 | Basic manual only; Pro / Business manual or auto; System internal manual | Production Verified: use the effective plan in the desk and on booking submission. System stays internal. | ✅ Done | PR #170 `2df3587`, migration 244, 476 local tests, browser fixtures for all plans and Railway 8256364996 smoke checks. |
| R10.7 | 10-minute reply limit, then cancel and tell the customer | Done: 10 minutes for every request (and an appointment request still closes 15 min before its time) | ✅ Done | `requests_tick` (`20261212000125_reply_limit_10_minutes`); DB test |
| R10.8 | Reject without a required reason | Exists: ready reasons or «ارفض من غير سبب»; the server accepts an empty reason | ✅ Done | `src/app/barber/page.tsx` (`shop_respond`, `p_reason: ''`) |
| R10.9 | Barber proposes a new time; customer must accept | Done: «اقترح ميعاد تاني» (the shop's free slots, 7 days); the customer accepts (booked at once) or declines (cancelled); 30 minutes to answer | ✅ Done | migration `20261212000130_propose_new_time`; DB tests |
| R10.10 | Barber cancels with a reason; customer cancels before service; call and WhatsApp | Tested: require staff cancellation reason, protect service already started, and provide contact actions using existing authorized booking phone data. Awaiting live rollout. | ⬜ To do | migration `20261212000245_booking_cancellation_reason.sql`, customer ticket and barber desk; DB and phone tests |
| R10.11 | Manual arrival; 10-minute late grace then wait / cancel / move | Done: check-in exists; grace is 10 minutes by default (shop setting 2–20); first miss moves the customer back in the queue, a second miss cancels | ✅ Done | migration `20261212000131_late_grace_10_minutes`; `settle_shop` / `expire_grace` (`20261115000000_init`) |
| R10.12 | No-show record; warn on repeats; block in this shop | Done: the no-show count shows on each request; «ارفض وامنعه يحجز عندك» blocks the customer at this shop only (trigger on tickets, hint `shop_blocked`); the list and undo are in «سجل الطلبات» | ✅ Done | migration `20261212000129_shop_customer_blocks`; DB test |
| R10.13 | Basic «تم تقديم الخدمة»; Pro / Business finish + invoice now or later | The desk offers both actions to roles with POS access, and one completion action to Basic. Today’s unbilled bookings can be invoiced from the dashboard. Unbilled lookup for a later date and review of the legacy completion/payment flag remain open. | ⬜ To do | `src/app/barber/page.tsx`, `Dashboard.tsx` |
| R10.14 | Tabs new / confirmed / done / cancelled; search; filters; list + day / week / month calendar; archive | Production Verified: date range, name / phone search, status, service and recorded barber filters, 50-row paging, and calendar | ✅ Done | PR #168 at `5a0523c`; migration 242 applied; 474 local tests, browser fixture, green CI and Railway 8255973297 smoke checks. Older tickets are filterable by a barber only when they have one recorded. |
| R10.15 | Notifications: accept, reject, reminder, «one person before you», rate after done | Exists (reminder, near alert, rate prompt) | ✅ Done | `booking_near_alerts`; `20261121000000_shop_tools.sql:301`; `src/components/RatePrompt.tsx` |
| R10.16 | Each accepted platform request counts once, even if cancelled; manual ones never count | Done: counted at acceptance; receipts never counted; since phase 03 a walk-in and a desk booking («حجز جديد») never count either | ✅ Done | `shop_usage`; `20261204000000_pos.sql:5`; `shop_add_walk_in`, `shop_desk_book` (`20261212000232_desk_booking_and_home.sql`) |
| R10.17 | Alerts at 80 / 90 / 100 %; stop new requests at the limit; reset monthly even on yearly plans; no carry-over | Done: notifications at 80 / 90 / 100 %, screen warning from 80 %, refused at the limit, monthly `shop_usage` | ✅ Done | `take_tickets` (`20261212000126_usage_alerts_80_90_100`); `src/components/barber/Usage.tsx`; DB test |

## 11. Queue and chairs — Phase 07

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R11.1 | Queue only on System / Pro / Business; chairs up to 5 / 15 / 50 | Done: the queue is in the Pro / Business / System desks only (Basic has none); chairs and linked workers capped per plan by trigger `chairs_plan_limits` | ✅ Done | `deskNav` in `src/lib/desk-access.ts`; `20261212000127_plans_v2_system_tier` |
| R11.2 | Chair names, numbers, order; fixed or changing worker; free / busy / break / out of service | Part 1 tested: chair names (`chairs.label`, owner), numbers by order and «قدّم / أخّر» (`shop_chair_move`), «استراحة» and «عطلان» (`chairs.off_reason`, `shop_chair_state`; status values unchanged), shown on the desk and the shop page. Left: part 2, a fixed or a changing worker per chair | ⬜ To do | `20261115000000_init.sql:85`; migration `20261212000248_chair_names_order_states.sql`; DB tests «phase 07: chair names, order and states» |
| R11.3 | Walk-ins without a name or service; groups; bookings join the queue on arrival | Exists | ✅ Done | `src/components/barber/WalkIn.tsx`; migration `20261212000118_booking_ticket_turns` |
| R11.4 | Appointment priority; drag and drop; skip to end; move chairs; cancel with reason | Partial: appointment priority (existing), «آخر الدور», «انقله لكرسي» (or any free chair) and «الغي» with a required reason; no drag and drop yet | ⬜ To do | migrations `20261212000133_queue_skip_cancel`, `20261212000134_queue_move_chair`; DB tests |
| R11.5 | Service timer; edit services before invoice; several workers; pay now or later | Partial | ⬜ To do | `src/components/barber/Invoice.tsx` |
| R11.6 | Customer sees number, people ahead, wait; in-app only | Exists | ✅ Done | `src/app/(customer)/ticket/page.tsx`, `r/[id]/page.tsx` |
| R11.7 | **No external screen and no public tracking link** | Done: the TV screen is removed; `/screen/:slug` and `/tv/:slug` open the shop page | ✅ Done | `next.config.ts` redirects; page deleted |
| R11.8 | Wait limit and auto close with manual control; queue per branch; warn on open items at close | Owner's decision 2026-12-03: auto close means both the working hours and the wait limit. Part 1 tested: «القفل التلقائي» (owner, off by default) closes requests when the hours end and opens them when the hours start (`shops_hours_tick`, every minute); the tick acts only on a change of hours, so a manual open / close stays until the next change; on an auto close the owner is told what is still open; closing by hand first lists open requests, waiting / served people, today's appointments and an open cash shift (`shop_open_items`). «أقصى انتظار» refuses new «now» bookings (hint `shop_busy`); each branch has its own queue. Part 1 merged in #173. Part 2 tested: `shop_queue_state` tells anyone whether «now» bookings are taken and why not (`closed` / `busy`), with the same estimate and limit as the booking trigger; the shop page turns «دلوقتي» off with «زحمة» and moves to an appointment, refreshed every minute; the desk's «أقصى انتظار» says when it closed on its own. Awaiting merge, migrations 246 / 247 applied and live checks | ⬜ To do | migrations `20261212000135_shop_max_wait`, `20261212000246_auto_close_and_open_items.sql`, `20261212000247_queue_state_wait_limit.sql`; `src/components/LiveShop.tsx`; `src/app/barber/page.tsx` (`AutoCloseSetting`, `OpenSwitch`); DB tests «phase 07: auto close with the hours…» |

## 12. Shop system and shifts — Phase 08

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R12.1 | Dashboard and section grid (sales, invoices, accounts, cash, expenses, customers, services, products, drinks, staff, salaries, attendance, stock, purchases, suppliers, queue, appointments, loyalty, reports, log, settings) | Partial: most sections exist under «المزيد» and «الحسابات» | ⬜ To do | `src/app/barber/page.tsx:352-362`; `src/components/barber/Accounts.tsx` |
| R12.2 | Global search, favourites, own layout, sidebar | Partial: one search box in «المزيد» over sections, customers, services, products, invoices and live bookings (`shop_search`, by role); the search box is the one in the vertical «المزيد» list (R8.1); each person orders the list with «رتّب القائمة» (`prefs.more`), so the star favourites of the first version (`desk_favorites_get` / `_set`) are not shown. Own layout and the sidebar are not built (sidebar: phase 02 navigation) | ⬜ To do | `20261212000141_shop_crm_shifts_search.sql`; `src/components/barber/DeskSearch.tsx` |
| R12.3 | Open a shift with an opening balance; several shifts a day; close with cash count and differences | Exists | ✅ Done | `acc_shifts` (`20261212000000_accounting.sql:3`) |
| R12.4 | Owner re-opens with a reason; carry over open items; end-of-day report to share | Exists: `acc_shift_reopen` (owner, reason, latest shift only, voids the old cash difference, logged); open items carry over and are listed in `acc_day_report`; the report prints or goes out by WhatsApp / share | ✅ Done | `20261212000141_shop_crm_shifts_search.sql`; `src/lib/day-report.ts`; `Accounts.tsx` |

## 13. CRM, services and loyalty — Phase 08

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R13.1 | Customers added by hand and from invoices / bookings; name, phone, notes optional | Exists | ✅ Done | `shop_customers`, `shop_customer_save` (`20261204000000_pos.sql:216,239`) |
| R13.2 | Customer file: visits, invoices, services, debts, reviews | Partial: visits, invoices, services, tags, platform bookings (done / no-show) and reviews of the same phone. Debts wait for credit sales (phase 09) | ⬜ To do | `shop_customer_get` (`20261212000141_shop_crm_shifts_search.sql`) |
| R13.3 | Tags new / regular / VIP / custom; merge duplicates after preview | Exists: `shop_customers.tags` (VIP and the shop's own words); new / regular from the visits; filter in search; `shop_customer_duplicates`, `shop_customer_merge_preview`, `shop_customer_merge` (owner, `p_confirm`, logged with both cards) | ✅ Done | `20261212000141_shop_crm_shifts_search.sql`; `Customers.tsx` |
| R13.4 | Points and rewards, customisable | Partial: every 10th visit free | ⬜ To do | `20261124000000_style_loyalty.sql:1-2`; `20261212000119_loyalty_default_on` |
| R13.5 | Service categories, options, bundles, price per worker | Partial: per-worker commission rates only | ⬜ To do | `acc_staff.rates` (`20261212000000_accounting.sql:532`) |
| R13.6 | Optional manual cost; no supplies consumption | Partial: `cost` on items | ⬜ To do | `shop_items.cost` (`20261204000000_pos.sql:99`) |
| R13.7 | Historical prices kept; archive / pause services | Exists: receipts store line prices; `active` switch | ✅ Done | `receipts.items`; `shop_services.active` (`20261204000000_pos.sql:11`) |

## 14. POS — Phase 09

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R14.1 | Grid or list, photos, search by name | Exists | ✅ Done | `src/components/barber/Pos.tsx` |
| R14.2 | Barcode, external reader, camera | Done: a barcode per product / drink (unique per shop); a reader types it into «باركود» + Enter, or the camera reads it (BarcodeDetector, where the browser has it) | ✅ Done | `20261212000155_pos_lines_print_periods` (`shop_item_set_barcode`, `shop_item_by_barcode`); `Pos.tsx`, `Catalog.tsx`; DB test «review fixes» |
| R14.3 | Worker per service, quantities, several held invoices | Done: a worker per line (one of the shop's barbers); quantities; «علّق الفاتورة» sets carts aside on the device and picks them up again | ✅ Done | `20261212000155_pos_lines_print_periods`; `heldList` in `pos-lib.ts`; `Pos.tsx`; DB test «review fixes» |
| R14.4 | Custom price by permission, logged | Done: owner / manager may sell a line at another price; a barber or cashier is refused (hint `role_denied`); each change goes to the activity log (`receipt.price`) with the list price | ✅ Done | `20261212000155_pos_lines_print_periods`; DB test «review fixes» |
| R14.5 | Discount amount or % per line or invoice; staff limits; offers; coupons; free service with reason | Done: discount per line (amount or %) and per invoice (amount or %); a line given away needs a reason; staff cap per shop (`max_discount_pct`, owner / manager not capped); shop promo codes (% or amount, expiry, use limit, on / off); loyalty free visit as before | ✅ Done | `20261212000155_pos_lines_print_periods` (`shop_promo_save`, `acc_set_discount_limit`); `AccExtras.tsx`; DB test «review fixes» |
| R14.6 | Cash, card, InstaPay, wallets, credit, custom methods | Done: cash, card, wallet, InstaPay / Vodafone Cash (server), split, credit, and «تاني» paid into one of the shop's own accounts (bank / custom), shown by its name on the invoice | ✅ Done | `20261212000155_pos_lines_print_periods` (`pos_accounts`, `receipts.account_id`); DB test «review fixes» |
| R14.7 | Split payment across methods (full total only) | Done: «تقسيم» splits the full total across 2–4 methods (cash, card, wallet, other); the parts must equal the total; each part enters its own money account | ✅ Done | `20261212000153_pos_split_and_credit` (`pos_sell`, `acc_on_receipt`); DB test «review fixes»; `Pos.tsx` |
| R14.8 | Credit (آجل) for the full invoice, registered customer, owner limit; collect in full only | Done: «آجل» for the whole invoice, for a customer in the book, within the owner's limit per customer (0 = off); no money enters an account until it is collected in full («الآجل» → «حصّل», `pos_collect`) | ✅ Done | `20261212000153_pos_split_and_credit`; `src/components/barber/Debts.tsx`; DB test «review fixes» |
| R14.9 | Change due; tip kept apart from revenue | Done: «الزبون دفع» shows the change for cash; the tip is kept out of the total and the reports, and enters the drawer as a `tip` ledger row | ✅ Done | `20261212000155_pos_lines_print_periods`; DB test «review fixes» |

## 15. Invoices, printing, returns — Phase 09

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R15.1 | One number sequence per business (all its branches), safe under concurrency | Done: one number sequence per business (all the owner's shops) under a row lock (`business_counters`, trigger on receipts), starting after the highest number in use | ✅ Done | `20261212000155_pos_lines_print_periods`; DB test «review fixes» |
| R15.2 | A4, 58 mm, 80 mm | Done: paper 58 mm / 80 mm / A4 per shop; the invoice prints at that width | ✅ Done | `20261212000155_pos_lines_print_periods` (`acc_receipt_set`); print CSS in `globals.css` |
| R15.3 | Logo, name, address, closing message | Done: logo, name, first line, address and closing message on every invoice | ✅ Done | `20261212000155_pos_lines_print_periods`; «شكل الفاتورة» in `AccExtras.tsx`; `Invoice.tsx` |
| R15.4 | PDF single and batch; WhatsApp; share; reprint logged | Done: print, PDF (the print screen's «Save as PDF», file named after the invoice), all of a day's invoices at once, WhatsApp and share; every print / PDF is logged and a reprint says «نسخة رقم …» | ✅ Done | `20261212000155_pos_lines_print_periods` (`pos_print_log`); `Invoice.tsx`; DB test «review fixes» |
| R15.5 | No taxes for now; never called a tax invoice | Done: the tax field is gone and POS adds no tax line (the column stays, saved as 0) | ✅ Done | `src/components/barber/Accounts.tsx`, `src/components/barber/Pos.tsx` |
| R15.6 | Edit an approved invoice keeping the original, reason, who, when | Done: «تعديل» voids the invoice with the reason («تعديل: …», who and when kept) and writes the corrected one in the same step, linked by `receipts.replaces`; owner / manager any day, others that day | ✅ Done | `20261212000154_pos_returns_and_edits` (`pos_edit`); DB test «review fixes»; `Invoice.tsx` |
| R15.7 | Full or partial return; restock good items only; refunds | Done: «مرتجع» full or partial as a return invoice (credit note, negative, own number, linked to the sale); good items back to stock, damaged ones not; never more than sold; the refund leaves the money account of the method picked; reports net it out | ✅ Done | `20261212000154_pos_returns_and_edits` (`pos_return`); DB test «review fixes»; `Invoice.tsx` |
| R15.8 | Void reverses the money effect; invoices never deleted | Exists | ✅ Done | `receipts_no_delete` trigger (`20261204000000_pos.sql:278`), `pos_void` |

## 16. Accounts, profit, cash boxes — Phase 09

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R16.1 | Revenue by services / products / drinks / other | Exists | ✅ Done | `line_kind` (`20261204000000_pos.sql:517`) |
| R16.2 | Expenses with ready and custom categories, note, optional attachment; recurring with review | Done: ready and custom categories, note, a photo of the bill; recurring expenses arrive «مستني مراجعتك» and the owner confirms or corrects the amount | ✅ Done | `20261212000155_pos_lines_print_periods` (`acc_expense_attach`, `acc_expense_review`); `Accounts.tsx`; DB test «review fixes» |
| R16.3 | Profit after goods, services, staff and due expenses; profit vs. cash vs. debts | Done: «الربح الصافي»: sales after discounts and returns, cost of goods sold, gross profit, expenses (and those awaiting review), staff, net profit; next to it the money received and the credit still owed | ✅ Done | `20261212000155_pos_lines_print_periods` (`acc_report` → `summary`); `SummaryCard` in `AccExtras.tsx`; DB test «review fixes» |
| R16.4 | Several cash boxes per branch; deposit / withdraw with reason; transfer; differences | Exists: money accounts with a ledger | ✅ Done | `acc_accounts`, `acc_ledger` (`20261212000000_accounting.sql:26-38`) |
| R16.5 | Reports by worker, service, product, branch, method, period; PDF / Excel / print | Done: by worker, service, product, method and period (branches: phase 12); CSV, Excel and print / PDF | ✅ Done | `Accounts.tsx` (`downloadXls`), `SalesReport.tsx` |
| R16.6 | Close periods; logged corrections | Done: the owner closes every day up to a past day; nothing dated in it can be added, voided or changed (receipts, expenses, ledger, purchases, staff pay); corrections are new entries dated today; reopening needs a reason; both logged | ✅ Done | `20261212000155_pos_lines_print_periods` (`acc_close_period`, `acc_reopen_period`, trigger `acc_period_guard`); «قفل الفترات»; DB test «review fixes» |
| R16.7 | Money in decimal or integer units, never floating point | Exists: `numeric(12,2)` and `int` EGP | ✅ Done | `20261212000000_accounting.sql:8`; `receipts.total int` |

## 17. Staff and pay — Phase 10

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R17.1 | Worker record (name, phone, photo, job, hire date, code); status active / leave / stopped / left; no documents | Done: phone, job, hire date, staff code, status active / on leave / stopped / left (with the day it changed); no documents; a worker who left keeps the history | ✅ Done | `20261212000156_staff_record_instalments` (`acc_staff_profile_set`, `acc_staff_profiles`); «بيانات الحلاق» in `Accounts.tsx`; DB test «review fixes» |
| R17.2 | Worker without an account | Exists (chair with `barber_name`) | ✅ Done | `chairs.barber_name` |
| R17.3 | Pay types: fixed, %, daily, weekly, fixed + %, per service; own pay cycle; change from a date | Done: pay types monthly, daily (× days worked), weekly (× weeks worked), commission only, salary + commission, per service; a pay cycle (month / week); each change is a version that starts from a chosen month (never a past one) | ✅ Done | `20261212000157_staff_pay_types_commissions` (`acc_staff_pay`, `acc_staff_pay_set`, `acc_staff_statement`); «طريقة القبض» in `Accounts.tsx`; DB test «review fixes» |
| R17.4 | Commissions per worker / service / product / drink; before or after discount; due on approval; split; tiers | Done: % per service (per worker), on products and on drinks; before or after the discount; tiers by the month's sales; a line shared by 2 – 3 workers splits its commission; only paid invoices earn (unpaid credit waits for collection); returns take their share back | ✅ Done | `20261212000157_staff_pay_types_commissions` (`acc_staff_lines`, `pos_sell` shared lines); `Pos.tsx`; DB test «review fixes» |
| R17.5 | Attendance in / out, schedules, lateness, overtime, leave | Done: check in / out; a weekly schedule per worker; late days and minutes (after a grace, 10 min by default); overtime past the scheduled hours; absent days (a past scheduled day with no attendance and no approved leave); leave annual / sick / unpaid / other, added by the owner or requested and approved / refused with a reason; the owner fixes a forgotten day with a reason, logged | ✅ Done | `20261212000158_staff_attendance_leave`; `src/components/barber/StaffAttendance.tsx`; DB test «review fixes» |
| R17.6 | Advances, instalments, bonuses, deductions, tips | Done: advance (also in 2 – 24 monthly instalments, deducted month by month), bonus, deduction, payout; tips per worker for the month (kept apart from revenue, R14.9) | ✅ Done | `20261212000156_staff_record_instalments` (`acc_staff_advance_plan`, `acc_staff_tips`); DB test «review fixes» |
| R17.7 | Pay slip PDF, approval, pay from a cash box, final settlement | Done: the owner approves a worker's month (the statement is frozen), pays it once from the money account picked, and prints it or saves it as PDF; the final settlement approves and pays what is due up to today and marks the worker as left | ✅ Done | `20261212000159_staff_payslips_self_service` (`acc_payslip_approve`, `acc_payslip_pay`, `acc_staff_final_settlement`); `PaySlips.tsx`; DB test «review fixes» |
| R17.8 | Worker's own account sees only their data; requests advance / leave | Done: «فلوسي» in the worker's own account: this month's sales, pay, commission, advances and what is due, their slips (print / PDF), and requests for a leave or an advance; they see only their own chair; the owner is notified and approves or refuses with a reason | ✅ Done | `20261212000159_staff_payslips_self_service` (`staff_me_pay`, `staff_request_leave`, `staff_request_advance`, `staff_advance_decide`); `MyPay` in `PaySlips.tsx`; DB test «review fixes» |
| R17.9 | No per-worker rating (shop rating only) | Exists: `reviews.chair_id` is stored but no screen shows a score per worker; the shop has one rating | ✅ Done | no per-chair rating in `src/app/(customer)` or `LiveShop.tsx` (grep) |

## 18. Stock, purchases, suppliers — Phase 11

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R18.1 | No supplies consumption at all | Exists: none was ever built | ✅ Done | grep `consumption` / recipes = 0 |
| R18.2 | Products and drinks with stock, cost and sale price | Exists | ✅ Done | `shop_items`, `stock_moves` (`20261204000000_pos.sql:91,110`) |
| R18.3 | Barcode, units and conversions, variants, prices per branch | Done. The catalog saves barcode and opening stock atomically. Stock entries support packs and base units. Variants have individual barcodes, prices, stock and receipt names. Each branch has its own catalog and prices (a branch is its own shop); a stock transfer copies a missing item with the source price, which the branch can change | ✅ Done | `catalog_packs_and_stock_entries`, Catalog.tsx, `…238_branch_moves`; DB test R20.3 (prices per branch) |
| R18.4 | Stock down on sale, up on receipt; no selling below zero; minimum alert; expiry; damaged / lost | Sales, receipts and restocks move stock; stock can't go below zero (`shop_items.stock >= 0`); low-stock alerts; damaged and lost stock with signed history; expiry dates per received batch (supplier invoice / order receipt, or entered for stock on the shelf) with an expiry report that matches stock to the latest batches first (`stock_expiry`, `inventory_expiry`) | ✅ Done | `catalog_packs_and_stock_entries`, `20261212000211_stock_expiry.sql`, InventoryExtras.tsx, DB billing tests |
| R18.5 | Several warehouses | Done as one warehouse per branch: each branch keeps its own stock, moves and counts; stock moves between them by transfer (R18.9). Several stores inside one branch are not built | ✅ Done | `…236_branches_billing`, `…238_branch_moves`; DB test R20.3 |
| R18.6 | Purchase orders, partial receipt, shipping on cost, returns, attachments | Purchase orders with partial and full receipt at the ordered cost (`acc_po_*`), shipping spread over line cost, retry-safe receipts, purchase returns capped per purchase that unwind cost and lower what is owed (`acc_purchase_return`), invoice photo (`acc_purchase_attach`) | ✅ Done | `inventory_costing_and_counts`, `purchase_orders_returns_statement`, SupplierExtras.tsx, DB billing tests |
| R18.7 | Supplier record, statements, payments | Supplier record and payments (accounting), statement for any period with opening balance, running balance and closing balance (`acc_supplier_statement`); what is owed counts returns | ✅ Done | `20261212000210_purchase_orders_returns_statement.sql`, SupplierExtras.tsx, DB billing tests |
| R18.8 | Stock count with owner approval | Staff start and fill a count against a snapshot; only the owner approves (difference applied to today's stock as a `count` move) or cancels; one count at a time; retry-safe | ✅ Done | `stock_counts`, `stock_count_*` (`20261212000201_inventory_costing_and_counts.sql`), StockCount.tsx, DB billing tests |
| R18.9 | Branch stock transfers, central buying | Done: `branch_move_stock` moves stock out of one branch and into another (`transfer_out` / `transfer_in`) at the source's average cost, matching the item by barcode or name or making it there; central buying = the main shop buys (purchases, POs) and transfers to branches; every transfer in `branch_transfers` (locked) | ✅ Done | `20261212000238_branch_moves.sql`, `BranchMoves` in `Branches.tsx`; DB test R20.3 |
| R18.10 | Moving weighted average cost; reports; labels | Moving weighted-average cost on receipt, unwound on void and return; owner stock valuation (cost and selling price) and expiry report; product labels with name, price and a Code 128 barcode printed on 50 × 30 mm labels | ✅ Done | `inventory_costing_and_counts`, `stock_expiry`, `src/lib/code128.ts` (+ unit test), InventoryExtras.tsx, StockCount.tsx |

## 19. Subscriptions and payment — Phase 12

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R19.1 | Manual payment only: InstaPay for the bank account and Vodafone Cash for the wallet; details set by admin | Both methods use the owner-specified number, verified through the live payment settings on 2026-12-02 (C-15) | ✅ Done | `app_settings.pay_targets`; subscription checkout DB tests |
| R19.2 | Pick plan and cycle; see price and discount; send proof | Exists: payer, reference and receipt image | ✅ Done | `plan_order` (`20261212000122_review_fixes`); `subscription_transfer_receipts` (`20261212000121_transfer_receipts`) |
| R19.3 | **7-day temporary activation on proof**, once only, locked if not confirmed | Done (C-07 resolved by the plan): sending proof on a manual plan order while the shop has no access opens 7 temporary days once per shop (`subscriptions.temp_*`, trigger `invoices_temp_activation`); refusal or void locks again, confirmation hands over to the paid period (`invoices_temp_close`). Temporary days are not paid days | ✅ Done | `20261212000212_plan_grace_and_temporary_activation.sql`; DB test «plan lifecycle» |
| R19.4 | Admin approves (starts the paid period) or refuses with a reason; can re-submit | Exists: `admin_confirm_payment` confirms (settle_invoice starts the period) or refuses with a reason (`invoices.reject_reason`, notified); the owner sends a new order | ✅ Done | `20261212000121_transfer_receipts` |
| R19.5 | One receipt can't be reused | Done: the same receipt picture (SHA-256) or transfer reference can't be sent for a second order while the first is waiting or paid; a refused order frees it (hint `receipt_used`) | ✅ Done | `20261212000150_payment_receipt_once`; DB test «review fixes» |
| R19.6 | Manual renewal; alerts 7 / 3 / 1 days before end | Done: manual renewal; a notification 7, 3 and 1 days before the free month or the paid period ends, once each (`plan_end_reminders_tick` in the hourly `billing_tick`), plus the home banner (R7.8) | ✅ Done | `20261212000151_plan_end_reminders`; DB test «review fixes» |
| R19.7 | 7-day grace after a paid period; then lock all but renewal and support; data kept | Done (C-08 resolved by the plan): `sub_state` gives 7 days of `grace` after any paid period (was 3 days, auto-renewal only), then `ended` locks bookings and listing while renewal, support and data stay; the home banner counts the grace days | ✅ Done | `20261212000212_plan_grace_and_temporary_activation.sql` (`sub_state`, `shop_home_status`); DB test «plan lifecycle» |
| R19.8 | Launch offer: Dec 2026 + Jan 2027 free for pre-launch shops, Feb 2027 50 %, after launch 1st month free and 2nd half price; dates from admin settings | Done (C-06 resolved by the plan): `app_settings.launch_offer` {free_until, launch_on} (default 1 Feb 2027 both), set in admin «عرض الافتتاح» (`admin_set_launch_offer`); shops approved before the launch day are free until free_until (`begin_shop_approval_trial`, and existing pre-launch trials lengthened by `launch_offer_apply`, never shortened); after it, one free month; the first paid month stays half price (`plan_quote_for`) | ✅ Done | `20261212000220_launch_offer_dates.sql`, `AdminPlans.tsx`; DB test «launch offer» |
| R19.9 | Upgrade now at the price difference; downgrade at period end; keep locked data readable | Upgrades charge the remaining difference and apply on approval. A prepaid downgrade starts when the current period ends. Owners can read desk records after the plan changes. | ✅ Done | `20261212000233_prorated_plan_changes` and `20261212000234_shop_record_archive`; PGlite billing, saved records and owner access tests |
| R19.10 | Block downgrade until active workers fit the new limit | Checkout and payment review check the destination plan limit. Workers on leave count; stopped or departed workers keep their records. | ✅ Done | `20261212000231_downgrade_staff_limit`; PGlite checkout and settlement regression |
| R19.11 | Payment history, invoices PDF, e-mail; manual refund logged | Done: «مدفوعاتك» pages every plan payment (`plan_payment_history`); each paid invoice gets a fixed number and a printable page `/barber/plan-invoice/[id]` saved as PDF from the browser (`plan_invoice`, owner or payments admin); the owner is e-mailed the paid invoice and each refund (`receipt` / `refund` in the payment mail queue, to a real e-mail only); a payments admin logs a manual refund with amount, method, reference and reason (`admin_refund_payment`), capped at what was paid, never edited, in the platform audit log, the owner notified. A refund does not end the plan by itself | ✅ Done | `20261212000235_plan_payment_history_refunds.sql`, `PlanPayments.tsx`, `AdminDashboard.tsx` (RefundForm), `subscription-payment-mail.ts`; DB test «payment history, plan invoices and logged refunds (R19.11)», mail test |

## 20. Branches — Phase 12

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R20.1 | Business only; one branch included; extra branches billed, synced to the main period | Done: a Business owner opens a branch from «الاشتراك» (`branch_create`: a shop with `shops.main_shop_id`, the main shop's services, prices and hours); a branch runs on the main shop's subscription (`effective_subscription`), cannot order a plan (`invoices_branch_guard`, hint `branch_plan`), and in a paid period needs its fee paid up to the main period end (`shops.branch_paid_until`), else it is locked; one transfer invoice (`invoices.kind = 'branches'`, `branch_fees_order`) pays every due branch, prorated by the days left; off Business the branches are locked with their data kept; the desk switches shop / branch | ✅ Done | `20261212000236_branches_billing.sql`, `Branches.tsx`, `ShopSwitch` in `src/app/barber/page.tsx`; DB test «branches on Business, billed and synced to the main period (R20.1, R5.7)» |
| R20.2 | Each branch has its own data; central management; branch managers | Done: each branch is its own shop, so its bookings, queue, receipts, stock, staff and accounts are its own and every desk function checks the caller's role there; central management for the owner: «كل الفروع النهارده» (`branches_overview`: state, open, customers, income, profit, waiting, staff, managers per shop) plus `acc_consolidated` for all the owner's shops; a branch manager is a linked worker with the «manager» role set from there (`branch_manager_set`) and cannot open the main shop, other branches or owner functions | ✅ Done | `20261212000237_branch_management.sql`, `BranchesOverview` in `Branches.tsx`; DB test «branch data, central management and branch managers (R20.2)» |
| R20.3 | Move staff and stock between branches keeping history; pause; archive | Done: `branch_move_worker` moves a linked worker with role, commission and staff file to the other branch (the old place stays unlinked as history, its staff file «left»; refused while they have live bookings); `branch_move_stock` (R18.9); `branch_set_status` pauses, archives or brings back a branch (needs no live bookings; paused / archived = locked, not billed, data kept; archived leaves the central view); `branch_transfers` log, never edited, read by `branch_transfer_log` | ✅ Done | `20261212000238_branch_moves.sql`, `Branches.tsx`; DB test «moving staff and stock between branches, pause and archive (R20.3)» |

## 21. Referrals and promo codes — Phase 13

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R21.1 | Shop invites shop: one free month for the inviter after the invitee's first confirmed payment | Done: the inviter gets one month after the invited shop's first real payment (a code-free activation doesn't count); the invited shop's own month was dropped | ✅ Done | `shop_invite_reward`, `settle_invoice` (`20261212000148_referral_rewards_and_promo_codes`); DB test |
| R21.2 | Reward for the invited shop set by admin | Done: admin sets 0–3 months («مكافآت الدعوات»); the value is fixed on the shop when it types the code | ✅ Done | `admin_set_invitee_reward`, `shops.referral_invitee_months` (`20261212000148_referral_rewards_and_promo_codes`); DB test |
| R21.3 | System plan gets no rewards | Done: every reward to a plan without `referral_rewards` is written «refused» | ✅ Done | `shop_reward_grant`, `shop_rewards_apply` (`20261212000148_referral_rewards_and_promo_codes`); DB test |
| R21.4 | 10 new customers who finish a real first service = one free month; no reward for the customer | Done: each full 10 counted customers = one month, no partial credit. Old 10 % credits already earned stay usable (C-04: kept, not converted) | ✅ Done | `referral_milestones`, `shop_rewards` (`20261212000148_referral_rewards_and_promo_codes`); DB tests incl. data migration |
| R21.5 | Code, link, QR, image, PDF, print; log of accepted / pending / refused | Partial: code, link, QR, WhatsApp share, rewards log (applied / waiting / refused) for the owner and the admin. No image or PDF export | ⬜ To do | `src/components/barber/ReferralCard.tsx`, `admin_referral_settings` |
| R21.6 | Promo code as %, amount or free period; per plan and cycle | Done: `kind` pct / amount (EGP) / period (months), `plans`, `cycles` | ✅ Done | `coupons`, `coupon_for`, `plan_order` (`20261212000148_referral_rewards_and_promo_codes`); DB test |
| R21.7 | **One use in total per code**, and once per shop; must expire | Done: one use in total (an open or paid order holds it), expiry required; old codes made one-use (old limit kept in `legacy_max_uses`), codes without expiry got 30 days | ✅ Done | `coupons_one_use`, `admin_coupon_save` (`20261212000148_referral_rewards_and_promo_codes`); DB tests incl. data migration |
| R21.8 | 100 % code activates on its own | Done: any code that leaves nothing to pay (100 %, amount ≥ price, free period) starts the plan; admin switches codes on / off | ✅ Done | `plan_order`, `admin_coupon_set_active` (`20261212000148_referral_rewards_and_promo_codes`) |
| R21.9 | Campaigns with budget and stats | Missing | ⬜ To do | — |
| R21.10 | Stop self-referral, duplicates and fakes; review suspicious ones | Partial: self, staff, same owner, swapped shop codes and duplicate rewards blocked (unique ledger); only a real payment rewards an invite; the admin can refuse a waiting reward. No automatic fake detection | ⬜ To do | `shop_apply_referral`, `admin_reward_refuse` (`20261212000148_referral_rewards_and_promo_codes`) |

## 22. Customer app — Phase 14

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R22.1 | Bottom bar «الرئيسية — حجوزاتي — حسابي» (3 tabs); favourites inside «حسابي» | Done: 3 tabs; nearby and the map open from «الرئيسية»; favourites in «حسابي» | ✅ Done | `src/components/CustomerShell.tsx` |
| R22.2 | Browse without an account; sign up when booking | Exists | ✅ Done | `src/components/CustomerEntry.tsx` |
| R22.3 | GPS with permission or an area; list and map; nearest first | Exists | ✅ Done | `src/components/NearbyBarbers.tsx`, `/api/nearby` |
| R22.4 | Search by shop / area / service; filters (distance, price, rating, time, open) | Done: one search box for shop name, area and service; sort nearest / top rated / cheapest; open now, free chair now, distance, starting price, minimum rating, service. «Time» = open now plus the next opening time of a closed shop | ✅ Done | `src/lib/shop-filters.ts` (+ test), `src/components/NearbyBarbers.tsx`, `nearby_shops` (`20261212000146_customer_search`) |
| R22.5 | Admin-featured shops marked clearly; closed shows its opening time | Done: admin «ميّزه 30 يوم» sets `shops.featured_until`; customers see «مميّز من احلقلي» on the card and the shop page until that date (order stays nearest first; dates and order beyond this are R25.4). A closed shop shows «بيفتح … الساعة …» from its week hours | ✅ Done | `admin_set_featured`, `shop_next_open` (`20261212000146_customer_search`); DB test «phase 14: customer search» |
| R22.6 | Shop page: photos, hours, services, prices, lengths, reviews, barbers, fixed book button, share, maps, offers | Exists mostly | ✅ Done | `src/components/LiveShop.tsx`, `20261130000000_barber_profiles` |
| R22.7 | One-page booking; several people; notes; price / length / time summary | Done: one page; up to the max people, services and a note per person; the summary shows the barber, the time, each person's price, the length («حوالي 45 دقيقة», or «من 5 لحد 5:45» for an appointment) and the total | ✅ Done | `src/components/LiveShop.tsx` |
| R22.8 | Wait for acceptance **without a visible countdown** | Checked: «قيد التأكيد» shows no timer and no minutes (the fixed «10 دقايق» text was removed: appointments wait longer, C-16) | ✅ Done | `src/app/(customer)/r/[id]/page.tsx` |
| R22.9 | Re-book at today's prices; change = cancel + new; upcoming / done / cancelled | Done: «احجز تاني» opens the shop with the same people and services (only the choice is in the link, prices come from the shop now); «غيّر الحجز» cancels and opens a new booking; tabs upcoming / in progress / done / cancelled | ✅ Done | `src/lib/rebook.ts` (+ test), `src/app/(customer)/bookings/page.tsx`, `src/app/(customer)/r/[id]/page.tsx` |
| R22.10 | **Customer signs in by phone only** | Partial (owner's decision 2026-12-01): new customer accounts by phone only; Google still signs in an existing account and can be linked after a phone sign-up; «دخول سريع» stays | ✅ Done | `src/app/auth/callback/page.tsx`, `src/components/CustomerEntry.tsx` |
| R22.11 | Name + phone on first booking; optional photo; notification choices; delete account | Exists mostly | ✅ Done | `CustomerEntry.tsx`; `delete_my_account` |
| R22.12 | No external ads, no home visits, no System shops | Done: no ads; home visits removed (R4); System shops hidden by `shop_listed()` | ✅ Done | `20261212000127_plans_v2_system_tier`, R4.1 |

## 23. Reviews — Phase 14

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R23.1 | Shop rating 1–5 only after a real finished platform service | Exists: one review per ticket | ✅ Done | `reviews` PK `ticket_id` (`20261115000000_init.sql:134-143`) |
| R23.2 | **No public reply from the barber** | Done: reply box and reply display removed; RPC closed to browser roles; old replies kept | ✅ Done | migration `20261212000124_no_review_replies`; DB test «no public review replies» |
| R23.3 | Three suggestions per star, multi-select, reset when stars change | Done: `review_suggestions` (3 per star, Arabic + English) seeded with the plan's §23 texts; the admin edits them («اقتراحات التقييم»); several can be picked; changing the stars clears them; `rate_visit` keeps only the chosen star's current suggestions | ✅ Done | `20261212000147_review_suggestions_edit_sort`; `src/components/RateVisit.tsx`, `visit-review.ts` (+ test); DB test «phase 14: reviews» |
| R23.4 | Edit with date; report; admin hides with a reason; sort newest / highest / lowest | Done: the customer edits their review within 30 days (`edited_at`, «اتعدّل في …» shown); report stays (`safety_reports`); the admin must give a reason to hide (`hidden_reason`), the rating is recounted; the shop page sorts newest / highest / lowest | ✅ Done | `rate_visit`, `my_review`, `admin_review_hide(ticket, hidden, reason)`, `shop_reviews(shop, limit, sort)`; `src/components/LiveReviews.tsx`, `AdminDashboard.tsx` |
| R23.5 | «محل جديد على إحلقلي» when no reviews | Done: the shop page header and the reviews card say «محل جديد على إحلقلي» when there are none | ✅ Done | `src/components/LiveReviews.tsx`, `src/components/LiveShop.tsx` |

## 24. FAQ chatbot and support — Phase 14

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R24.1 | FAQ bot with no AI, by section, per user type and plan | Done: «أسئلة شائعة» inside «محتاج مساعدة؟» (customer «حسابي», barber desk); sections bookings / account / reviews / problems / subscriptions / system / support; `faq_list(audience, plan)` filters by customer / barber and the shop's plan; starter Q&A seeded | ✅ Done | `supabase/migrations/20261212000223_faq_help_bot.sql`, `src/components/FaqBot.tsx`, `src/components/FollowUs.tsx`, DB tests «FAQ help bot» |
| R24.2 | Admin edits FAQ in Arabic and English | Done: admin tab «المساعدة» adds, edits, hides and deletes questions (Arabic required, English optional), per audience and plan; admin-only RPCs `admin_faq_*` | ✅ Done | `src/components/AdminHelp.tsx`, `supabase/migrations/20261212000223_faq_help_bot.sql` |
| R24.3 | WhatsApp and e-mail fallback; support details editable | Done: the bot always ends with the WhatsApp / e-mail buttons; the contacts live in `app_settings.support`, set by the admin (`admin_set_support`), read by every screen through `support_contacts()` (`src/lib/support.ts` is only the fallback) | ✅ Done | `src/lib/support-live.ts`, `src/components/SupportLinks.tsx`, `supabase/migrations/20261212000223_faq_help_bot.sql` |

## 25. Admin dashboard — Phase 15

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R25.1 | Separate responsive admin; shops, customers, plans, subscriptions, payments, codes, bookings, reviews | Partial | ⬜ To do | `src/app/admin/page.tsx`; `Admin*.tsx` components |
| R25.2 | Numbers, charts and reports; export PDF / Excel / CSV | Partial | ⬜ To do | `src/components/AdminDashboard.tsx`, `AdminBooks.tsx` |
| R25.3 | Edit data, status, plan, limits; suspend / restore with a reason; separate visibility switch | Partial | ⬜ To do | `20261128000000_admin_tools` |
| R25.4 | Featured shops with dates and order | Partial: listings | ⬜ To do | `src/components/AdminListings.tsx` |
| R25.5 | Logged, time-limited support session into a shop | Missing | ⬜ To do | — |
| R25.6 | Feature flags; areas; banners; policy versions with re-consent; maintenance mode | Partial: feature flags (`feature_flags`, `app_flags`, `flag_on`, super admin `admin_set_flag`, audited) and maintenance mode (message on every screen; new customer bookings and new shops refused in SQL, the team and walk-ins not) exist. Areas, banners and policy versions with re-consent are not built | ⬜ To do | `20261212000222_feature_flags_maintenance.sql`; `src/components/AdminFlags.tsx`, `MaintenanceBanner.tsx` |
| R25.7 | Notifications to groups, scheduled; bilingual templates | Missing | ⬜ To do | — |
| R25.8 | Support tickets | Missing | ⬜ To do | — |

## 26. Permissions — Phase 08 / 15

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R26.1 | Shop roles: owner, manager, cashier, barber, accountant, custom | Exists except «custom»: `chairs.role` manager / cashier / accountant / barber; `shop_role`, `shop_role_perms`, `require_shop_perm`; desk hides by `shop_my_access`. A custom role with its own permission list is not built | ⬜ To do | `20261212000140_shop_roles_audit_log.sql`; `src/lib/shop-roles.ts`; test «shop roles and the audit log» |
| R26.2 | Platform roles: super admin, admin, support, accountant, marketing, custom | Exists except «custom»: `platform_roles` (super_admin / admin / support / accountant / marketing), `platform_role_perms`, `platform_can(perm)` in every `admin_*` function; super admins give roles by verified phone (`admin_set_role`, never self, never the last super admin, never a barber account); the admin screen shows only the role's tabs. An account made admin by hand with no row counts as super admin. A custom role is not built | ⬜ To do | `20261212000221_platform_roles_mfa_audit.sql`; `src/components/AdminSecurity.tsx`; `docs/PERMISSIONS_MATRIX.md` |
| R26.3 | Admin 2FA required; re-check for sensitive actions | Exists: Supabase MFA (TOTP). A platform account with a verified factor, or every one when `admin_mfa_required` is on, needs an aal2 session for any admin function and for admin RLS reads; roles, prices / limits, payment numbers and account deletion need a code from the last 15 minutes (JWT `amr`). Enroll and step-up in «الأمان». Waits for the owner: enroll his authenticator app, then turn the switch on | ⛔ Blocked | `platform_aal_ok`, `platform_recent_mfa`, `admin_mfa_require` (`20261212000221_platform_roles_mfa_audit.sql`) |
| R26.4 | Protected audit log (who, when, action, before / after) | Exists: shop side `audit_log` (phase 08); platform side `platform_audit_log` written by triggers (roles, plans, settings, coupons, FX always; shops, accounts, invoices, subscriptions, reviews, listings, expenses, safety, transfer receipts when a platform account acts), with actor, role and 2FA level; update / delete / truncate refused; no browser grants; read with `admin_audit_log` | ✅ Done | `20261212000140_shop_roles_audit_log.sql`; `20261212000221_platform_roles_mfa_audit.sql` |
| R26.5 | Each worker sees only their own data | Exists: without «reports», `shop_report` / `shop_sales_report` show only the caller's chair; accounts and shifts need «shift»; the customer book needs «crm» | ✅ Done | `20261212000140_shop_roles_audit_log.sql`; test «a barber sees only their own numbers» |

## 27. Security — Phase 15 (critical items first)

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R27.1 | Audit for OWASP Top 10 and API Top 10 | Done: grants, RLS, IDOR probe of every browser RPC, roles, races, routes. F-01 (push SSRF) and F-02 (shop payment numbers public) fixed with tests; F-03 = S-06 | ✅ Done | `docs/SECURITY_AUDIT.md`; `20261212000139_security_audit_fixes` |
| R27.2 | Never trust client prices / totals / permissions | Exists: RPCs read prices from the DB | ✅ Done | `pos_sell` (`20261204000000_pos.sql:299`), `plan_quote_for` |
| R27.3 | RLS on every table; no service role in the browser | Exists | ✅ Done | `CLAUDE.md` security; `src/lib/server/otp.ts:40-44` (server only) |
| R27.4 | Rate limits and OTP protection; never reveal whether an account exists | Partial: S-01 … S-03 fixed; account-existence check of every route still to do | ⬜ To do | `src/lib/server/otp.ts:78-122`; `src/app/api/password/reset/route.ts` |
| R27.5 | File type and size checks on upload | Done: shop photos and the logo go through `/api/shop-photo` (size limit, type from the bytes); transfer receipts are checked by their bytes in SQL | ✅ Done | `src/app/api/shop-photo/route.ts`, `src/lib/image-type.ts`, `20261212000121_transfer_receipts` |
| R27.6 | CORS, security headers, HTTPS | Exists (HSTS, X-Frame-Options, CSP frame-ancestors) | ✅ Done | `next.config.ts:17-28` |
| R27.7 | Transactions, idempotency, no double bookings / commissions | Partial: `idempotency_key` on invoices; POS retry-safe | ⬜ To do | `20261204000000_pos.sql:1-3`; `invoices.idempotency_key` |
| R27.8 | Tests only on staging; no destructive tests on production | Missing: no staging environment. **Last item** (step 9): until then tests run on PGlite, and live checks only through throwaway scripts that delete what they make | ⬜ To do | `docs/railway.md` (one environment) |

## 28–31. Cleanup, performance, database, tests — Phase 15

| ID | Requirement | Today | Status | Evidence |
|---|---|---|---|---|
| R28.1 | Remove dead code and unused libraries after checking every use | Done (2026-12-02): an import graph of `src/` found no unimported file; 7 exports nothing used were removed after a repo-wide search (`KIND_LABEL` in pos-lib, `MAIN_KEYS`, `hasEnglish`, `fmtDate`, `isPhone`, `showPhone`, `PlanCycle`); every dependency in `package.json` is imported | ✅ Done | phase 15 dead-code PR |
| R28.2 | Remove unsuitable logs and test data before launch | Partial: `seed-dev --remove` exists | ⬜ To do | `scripts/seed-dev.cjs` |
| R29.1 | Measure before and after; lazy loading; pagination; indexes | Pending | ⬜ To do | — |
| R29.2 | Service worker, install, update, offline drafts only | Partial: PWA exists | ⬜ To do | `public/sw.js`, `public/manifest.webmanifest` |
| R30.1 | Daily backups; tested restore; rollback plan | Unknown: depends on the Supabase plan; not checked | ⬜ To do | `docs/railway.md` |
| R30.2 | Staged migrations that keep ids; no orphans | Exists: ordered migrations, CI order check | ✅ Done | `scripts/new-migration.cjs`, `src/lib/migrations.test.ts` |
| R31.1 | Unit / integration / E2E / security / money tests on separate data, per plan | Partial: Vitest + PGlite DB tests; no E2E | ⬜ To do | `src/lib/db.billing.test.ts`, `src/lib/*.test.ts` (21 files) |
| R31.2 | No release before tests pass, critical holes fixed, staging ready, rollback plan, owner's yes | Process rule. **Last item** (step 9), with staging | ⬜ To do | — |

---

## Conflicts between the plan and the live app

The plan says: "عند التعارض طبق القرار الأحدث والأكثر تحديدًا ووثقه" (on conflict, apply the newest, most specific decision). Every item below changes live data or a rule other code relies on, so each needs the owner's explicit answer before the phase starts.

| # | Topic | The plan wants | What exists now | Data affected |
|---|---|---|---|---|
| C-00 | **Feature freeze** | 15 phases, mostly new features (branches, payroll, stock, FAQ bot, campaigns…) | `AGENTS.md` §0: no new features since 2026-11-29. Only Maher + the owner can lift it, in a merged PR | None. **Lifted for this plan by #105** |
| C-01 | Home visits | Cancel home visits everywhere; keep history | **Already done** on 2026-11-30 (commit `61d4568`, migration `home_visits_off`). Leftovers: the `home` notification topic, the `home` receipt source, `home_default_price` | None. Only the cleanup of R4.4 remains |
| C-02 | Plans, prices and limits | System 150 / Basic 500 / Pro 1,000 / Business 5,000 EGP; workers and chairs 5 / – / 15 / 50 | `start` (tier 3, 500 tickets), `pro` (tier 2, 2,000), `chain` (tier 1, unlimited), plus retired `salon`. Prices in USD × fixed 50 (`plan_quote`). Only `monthly_tickets` as a limit | `plans` rows; `subscriptions.plan` and `invoices.plan` FK to `plans.key`; every `shop_tier` / `shop_mode` check; `PLAN_COPY`; price text on the landing page. Plan: keep the keys (`start` → Basic, `pro` → Pro, `chain` → Business), rename and re-price through `admin_set_plan`, add new limit columns |
| C-03 | New «System» tier | EGP 150, internal desk only, hidden from customers, no platform bookings, no rewards, no public offer | No such tier. «محل بسيط» (`start`) is the opposite: platform requests without a desk | New `plans` row; `shop_mode` / `shop_tier` and every RPC that branches on them; `shops_near` / search must hide it; trial and referral code must skip it |
| C-04 | Customer QR referrals | 10 new customers who finish a first real service = 1 free month; no partial reward | 10 % off the next monthly payment per qualifying customer, up to 100 % (`qr_referrals`) | `referrals`, `invoices.ref_credits`; shops that already hold credits. Decide: keep credits earned so far, or convert |
| C-05 | Shop-to-shop referrals | Free month for the **inviter** only; invitee's reward set by admin | Both shops get one free month after the invitee's first payment (`shop_growth`) | `shops.referred_by`, `referral_rewarded_at`; pending rewards |
| C-05b | Promo codes | **One use in total per code**, plus once per shop; expiry required; %, amount or free period | `coupons.max_uses` any number or unlimited; once per shop (since `review_fixes`); `expires_at` optional; % only | `coupons` rows such as shared codes (e.g. `MH50`) that more than one shop uses; `invoices.coupon` |
| C-06 | Launch offer | Dec 2026 + Jan 2027 free for shops registered before launch; Feb 2027 50 %; after launch 1st month free, 2nd half price; dates from admin settings | 1-month trial from admin activation, 50 % off the first paid month (`plans.discount_pct`), not date-based | `subscriptions.trial_ends_at` of every current shop; `plans.discount_pct`; new admin settings |
| C-07 | Temporary activation | 7 days of access on payment proof, only once, locked if not confirmed | No temporary access: the plan starts only when the admin confirms (`admin_confirm_payment` → `settle_invoice`) | `subscriptions` status values; `invoices` pending flow; revenue / referral counts must ignore temporary days |
| C-08 | Grace after expiry | Separate 7-day grace after a paid period, then lock all but renewal and support | A 3-day `grace` status exists only for an auto-renewal that is failing (`20261116000000_billing.sql:139-146`); no 7-day grace after a manual paid period | `subscriptions.status`, desk access (`src/lib/desk-access.ts`) |
| C-09 | Customer sign-in | Customers sign in **by phone only** | Google sign-in and anonymous «دخول سريع» for customers are live (`CustomerEntry.tsx`) | Existing customer accounts made with Google or anonymously: they must not be locked out (plan §30: no forced re-registration) |
| C-10 | Customer navigation | 3 tabs: الرئيسية — حجوزاتي — حسابي | 4 tabs (also «اكتشف») | UI only |
| C-11 | Barber account deletion | Self-service delete with confirmation, review and a recovery period | `AGENTS.md` §2: barbers and owners cannot delete themselves; admin deletes through `admin_delete_account` | **Resolved by the plan (phase 04, R8.12)**: self-service with a 30-day recovery period; the admin can still delete at once |
| C-12 | External queue screen | No external screen and no public tracking link («شاشة الانتظار مؤجلة») | `/screen/[slug]` (TV screen with a QR) is live; `/tv/:slug` redirects to it | None in the DB; route and its link in the shop tools |
| C-13 | Review replies | No public reply from the barber | `shop_review_reply` is live; replies are shown | `reviews.reply`, `replied_at` already stored |
| C-14 | Taxes | No taxes now; never call it a tax invoice | `acc_settings.tax_pct` and `service_pct` exist (0 by default) | Shops that set a tax % |
| C-15 | Bank payment | Owner clarification (2026-12-02): the bank account is paid through InstaPay; the wallet is paid through Vodafone Cash | Both manual methods use the same recipient number | `app_settings.pay_targets` |
| C-16 | Request reply limit | 10 minutes for every request | 10 min for "now", 60 min for appointments | `requests_tick` only |

---

## Security findings to fix first

These come before any phase. Fixes are allowed under the freeze. Each one needs a failing test first, then the fix.

| # | Severity | Finding | Evidence | Fix direction |
|---|---|---|---|---|
| S-01 | **Critical** (not yet proven by a test) | **OTP brute force by parallel requests.** `checkCode` reads `attempts`, compares, then writes `attempts + 1` in a separate step. Many requests sent at the same moment all read the same count, so the 5-try cap does not hold, and more than 5 guesses can be tried against one live code. Through «نسيت كلمة السر» a correct guess sets a new password = **account take-over**. The recent sync / audit session also reported this risk without a test. | `src/lib/server/otp.ts:107-122` | Make the check atomic in the DB: one `update … set attempts = attempts + 1 where id = … and attempts < 5 returning …` (or a SECURITY DEFINER function with `for update`), then compare. Add a concurrency test |
| S-02 | **High** | **No rate limit on the code-check routes.** `/api/password/reset` and `/api/phone/link` call `checkCode` with no `allow()` per IP or per phone. `/api/signin` and `/api/account` have limits. With S-01, nothing slows guessing | `src/app/api/password/reset/route.ts:11-20`; `src/app/api/phone/link/route.ts:33,51,77` | Add `allow('otp-check-ip:'+ip, …)` and `allow('otp-check-phone:'+phone, …)` on every route that calls `checkCode` or `consume` |
| S-03 | Medium | **Many guesses a day per phone.** Each new code resets the tries: 10 codes a day × 5 tries = 50 guesses a day per number, with no lock-out across codes | `src/lib/server/otp.ts:84-86,114` | Count failed checks per phone across codes (for example 10 a day), then block until the next day |
| S-04 | Low | Upload type check trusts the browser's MIME type (`file.type`), not the file's bytes | `src/app/api/shop-photo/route.ts:28` | Check the magic bytes (JPEG / PNG / WebP) on the server |
| S-05 | Process | No staging environment: every push to `main` deploys to the live site, and tests against real data run on production | `CLAUDE.md` (Railway auto-deploy); `docs/railway.md` | Make a Railway staging environment and a separate Supabase project before the money phases (09–12) **Moved to the last item of the plan** (owner, 2026-12-02) |
| S-06 | Process | No admin 2FA and no protected audit log. Needed before the admin can change plans, money and accounts more widely | R26.3, R26.4 | Built in phase 15 (`20261212000221_platform_roles_mfa_audit`). Owner: enroll 2FA in «الأمان», then turn «2FA required» on |

## Reconciliation checkpoint — 2026-12-02
At `9ae21de`, the numbered R-register has 220 rows: 135 marked Done, 85 To do. Phase 09 (24/24) and 10 (9/9) are recorded complete; this is not an independent runtime or production verification. See `REMAINING_EXECUTION_PLAN.md` for the complete unresolved-ID list and next work packages; keep this register as the source of truth. Phase 11 is next, with branch-dependent work coordinated with Phase 12. No requirement flags were changed by this reconciliation.


## Owner updates approved 2026-12-02

| Group | Subrequirements | Evidence and status |
|---|---|---|
| NEW-01 | A: simplified home and three tabs. B: remove the middle section from the latest reference. | A deployed in Customer V2 (d37c642). B pending identification of the reference section. |
| NEW-02 | A: location, weak-accuracy fallback and source separation. B: external photos, hours, directions and contact. C: live provider, billing and verification. | A–B deployed in ba30845 (PR #163). Local tests cover payloads and fallbacks. C blocked on Google Cloud key, limits and billing. |
| NEW-03 | A: selectable compact cards, actual prices and duration. B: restore draft and verify both themes and languages. | A deployed in d37c642. B partially covered by LiveShop session draft and earlier browser checks. |
| NEW-04 | A: reference, queue, services, worker and directions. B: honest estimate and realtime fallback. C: remove ticket QR. | A–B deployed in ba30845 (PR #163) and tested in a browser with isolated fixtures. C deployed in d37c642. |
| NEW-05 | A: simplified sign-in with existing verification. B: Google identity and auth domain. | A requires auth UX regression. B awaits Google Cloud and Supabase setup (R9.5). |
| NEW-06 | A: server-backed shop toggle and dashboard. B: dedicated subscription view. | Existing desk controls and subscription components need verification and consolidation. |
| NEW-07 | A: barber account and security. B: sessions and sign out other devices. C: unified support/social menus. | Existing account and help components cover parts. Barber account flow and session actions remain open. |
| NEW-08 | A: invoice layout and print formats. B: hide coupon from customer copies. C: two sources with historical compatibility. | Print/share code exists. B–C require review and implementation. |
| NEW-09 | A: Paymob hosted checkout and webhooks. B: sandbox, merchant and activation. C: card payments, Apple Pay and Google Pay. | Deferred by Owner (2026-12-03). Draft #167 closed, original branch `codex/paymob-test` retained. Existing manual payment stays in scope (R19.1). |

Phase 05 evidence: sign-in, linking and OAuth callback share the same internal return-path validator. The barber registration form keeps shop name and area in a per-account browser-tab draft. The plan selection and resume-later desk setup are included from #164. Google Cloud identity and custom domain remain externally dependent.
