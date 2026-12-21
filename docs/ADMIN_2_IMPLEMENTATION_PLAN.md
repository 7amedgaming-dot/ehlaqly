# Ehlaqly Admin 2.0: plan and tracker

The owner's brief (2026-12-09) asks for 37 sections in 6 phases. This file tracks what is done, tested and live.
A row is ✅ only when it works end to end (screen + database), has its test, and is merged. Status values:
✅ done · 🟡 part done · ⬜ not started.

## Phase 1: Critical UI/UX

| # | Task | Priority | Status | Files | Tests | Live |
|---|------|----------|--------|-------|-------|------|
| §9 | One confirm sheet, no word to type (shop delete; FAQ delete moved off the browser `confirm()`; deactivate now asks) | P0 | ✅ | `Dialogs.tsx` (title / note / cancel), `AdminDashboard.tsx`, `AdminHelp.tsx`, migration `admin_purge_one_confirm`, `/api/admin/purge-shop` | DB test «admin deletes a shop for good»; e2e shop-controls; checked in Chrome (cancel keeps the shop) | after merge + migration |
| §9 | Same sheet for every other risky admin action (bulk actions, booking cancel, subscription cancel) | P0 | ✅ | bulk shop actions: one sheet with the count and names (A3.8, 2026-12-15); booking cancel already asks (`AdminBookings.tsx`); the admin has no subscription-cancel action; payments keep their two buttons with a reason field | e2e `admin-shops-bulk`, `shop-controls` | after merge |
| §4 | Sidebar in groups, shrink to icons (saved per device), counts of shops and payments waiting, sections hidden without permission | P0 | ✅ | `src/app/admin/page.tsx`, `globals.css` | type-check, build, Chrome | after merge |
| §7 | Shop card: call / WhatsApp / e-mail on the card, every other action in one «⋯ إجراءات» menu, risky ones in red | P0 | ✅ | `AdminDashboard.tsx`, `AdminReviewShop.tsx`, `Icon.tsx` | e2e shop-controls, Chrome | after merge |
| §6 | Dashboard: what waits first, then the numbers (done earlier, #256) | P1 | 🟡 | period presets beyond 7/14/30, card ordering, growth charts per metric still to do | | |
| §5 | Header search (Ctrl+K): shops, people, bookings by id, plan payments, support tickets, each by permission | P1 | ✅ | `AdminSearch.tsx`, migration `admin_search_and_shop_detail` | DB tests «admin search and shop detail» | after merge + migration |
| §5 | Notification centre, quick actions, breadcrumbs | P2 | ⬜ | | | |
| §7 | Shops: filter by state, sort (newest / bookings / rating / name), 30 at a time, count | P1 | ✅ | `AdminDashboard.tsx` | type-check, build | after merge |
| §7 | Shops: table view, bulk actions, export | P2 | ✅ | `admin-dashboard/shops.tsx` (cards/table toggle, tick + «اختار الكل», bulk activate / verify / hide / show / suspend / restore through the existing per-shop RPCs, CSV of the filtered list) | e2e `admin-shops-bulk` | after merge (no migration) |
| §8 | Shop details panel: owner + last sign-in, activity, team, branches, setup checklist, subscription, last plan invoices (payments permission) | P1 | ✅ | `AdminShopDetail.tsx`, `admin_shop_detail` | DB tests | after merge + migration |
| §8 | Detail tabs for bookings, reviews, notes, audit of that shop | P2 | ⬜ | | | |
| §3 | Design system pass (skeletons, toasts, drawers, bottom sheets) | P1 | ⬜ | | | |
| §32 | Mobile pass 320 px and up | P1 | 🟡 | phones keep the scrolling section row; not re-checked at 320 px | | |

## Phase 2: Finance & Security

| # | Task | Priority | Status | Files | Tests | Live |
|---|------|----------|--------|-------|-------|------|
| §13 | Payments centre: every Vodafone Cash / InstaPay payment by status (waiting, new proof asked, confirmed, refused, void) with counts, date range, search (shop, payer, reference, invoice no.), who reviewed it, CSV export (formula-safe) | P0 | ✅ | `AdminDashboard.tsx` (AdminPaymentHistory), migration `admin_payments_center` | DB tests «payments review centre» | after merge + migration |
| §13 | Same transfer reference on two orders flagged (centre + waiting list); same picture and same payer were already flagged | P0 | ✅ | `admin_pending_payments`, `AdminPayments.tsx` | DB test | after merge + migration |
| §13 | Already there before Admin 2.0: confirm / refuse with reason, ask for new proof, 7-day temporary activation, receipt image, plan invoice | — | ✅ | | | live |
| §11 | Plans page: rename, sign-up description, hide from sign-up (existing shops keep the plan; the last sign-up plan cannot be hidden), display order, change history in pounds from the audit log. Prices, limits and features were already editable | P1 | ✅ | `AdminPlans.tsx`, `barber/page.tsx` (sign-up cards), migration `admin_plans_page` | DB tests «plans page» | after merge + migration |
| §11 | Per-plan yearly price, extension / renewal by hand, per-shop special discount, branch prices, expiry alerts | P2 | ⬜ | per-shop limits and plan change exist («الباقة والحدود») | | |
| §12 | Coupons: start day, kept to chosen shops, new subscribers only (on top of %, amount, free months, plans, cycles, expiry, one use, campaigns that existed) | P1 | ✅ | `AdminCoupons.tsx`, migration `coupon_targeting` | DB tests «coupon targeting» | after merge + migration |
| §12 | Stepped multi-month offers («شهرين ببلاش والتالت بنص التمن»), multi-use codes, extend by N months | P1 | ⬜ | needs invoice / subscription changes | | |
| §14 | Platform finance: refunds, net revenue, branch revenue, ARR, expected renewals in 30 days (kept apart from collected money), comparison with the period before; profit now takes refunds off (revenue, MRR, discounts, expenses, unpaid, overdue, CSV/PDF existed) | P1 | ✅ | `AdminBooks.tsx`, migration `admin_finance_and_audit` | DB test «platform finance» | after merge + migration |
| §25 | Audit log: filter by data type, action, who, dates, item id; «show older» paging; Arabic labels; write-once log (existing triggers) | P1 | ✅ | `AdminSecurity.tsx` (AuditLog), `admin_audit_log`, `admin_audit_actors` | DB test «audit filters» | after merge + migration |
| §24 | Roles: built-in and custom roles, 2FA, staff list existed; now per staff: last sign-in, changes in 30 days, signed-in devices (no IP shown) with sign-out per device (fresh 2FA, audited), stop / reactivate (existing suspend, never the super admin) | P1 | ✅ | `AdminSecurity.tsx`, migration `admin_staff_sessions` | DB test «admin team sessions» | after merge + migration |
| §26 | Remote config: switches and maintenance existed; now gradual rollout per switch (0–100 %, default everyone), «shops_signup_closed» switch (off), settings history from the audit log with roll back of one change (fresh 2FA, audited) | P1 | ✅ | `AdminFlags.tsx`, migration `remote_config_history` | DB test «remote config history» | after merge + migration |
| §26 | Close customer sign-up, minimum app version and update notices | P2 | ⬜ | needs the sign-up route and the Android wrapper | | |
| §24 | Finer per-section verbs (create / edit / delete / approve / export) beyond today's permission keys | P2 | ⬜ | | | |

## Phase 3: CRM and operations

| # | Task | Priority | Status | Files | Tests | Live |
|---|------|----------|--------|-------|-------|------|
| §10 | CRM: stage from what the shop did (sign-up not finished, review, trial used or not, paying, ending in 7 days, ended, inactive 30 days); owner, priority, next follow-up, lost reason; contact notes with outcome (write-once); due-today filter; board and table; WhatsApp templates that open a ready chat (never auto-send), editable by RPC | P1 | ✅ | `AdminCrm.tsx`, «متابعة المحلات» tab, migration `admin_crm` | DB test «shop CRM» | after merge + migration |
| §10 | CRM WhatsApp templates editor screen | P2 | ✅ | `AdminTemplates.tsx`, `AdminCrm.tsx` | e2e `admin-templates` | after merge (no migration) |
| §10 | CRM extras: bulk assign, CSV export, automatic tasks | P2 | ⬜ | | | |
| §16 | Bookings: filters (shop, type, dates, late), barber / services / expected wait in the list, details drawer with timeline and admin actions (customer = first name + last 4 digits), admin cancel with a reason (shops.edit + fresh 2FA, customer and shop notified, audited), performance report (1 / 7 / 30 days) | P1 | ✅ | `AdminBookings.tsx`, migration `admin_bookings_center` | DB test «admin bookings centre» | after merge + migration |
| §16 | Calendar view, CSV export | P2 | ⬜ | | | |
| §17 | Reviews: search by shop or customer, filter by stars and visible / hidden / reported, verified-booking badge, open report count, average and per-star summary, moderation trail per review, written policy (no hide for a low rating alone), «show older» paging; hide/show with reason (existing, audited), no delete | P1 | ✅ | `AdminReviews` in `AdminDashboard.tsx`, migration `admin_reviews_and_accounts` | DB test «reviews moderation» | after merge + migration |
| §15 | Accounts: details drawer from customer and barber search (role, sign-up, last sign-in, devices, bookings by status, recent bookings, shops, reviews, support, reports; phone last 4 only) | P1 | ✅ | `AdminAccountDetail.tsx` | DB test «account detail» | after merge + migration |
| §15 | Account suspend / reactivate with a reason and sign-out of every device: enforced in the database (`require_live_session` refuses a suspended account; its `auth.sessions` rows are deleted); accounts.delete + fresh 2FA; never self, deleted or super admin; admin-team accounts only with «platform»; audited | P1 | ✅ | `AdminAccountDetail.tsx`, migration `account_suspend` | DB test «account suspend» | after merge + migration |
| §15 | Account data export for authorised staff | P2 | ⬜ | | | |

## Phase 4: Growth and geography

| # | Task | Priority | Status | Files | Tests | Live |
|---|------|----------|--------|-------|-------|------|
| §18 | Geo dashboard: shops on a map by state, demand per ~5 km cell (bookings, counts only), per-area table (shops, live, paying, bookings, map listings), areas with no live shop, pins outside Egypt, possible duplicates (< 60 m); filters plan / state / area; map listings counted apart, never shown as bookable | P1 | ✅ | `AdminGeo.tsx` in «الخريطة», migration `admin_geo_dashboard` | DB test «geo dashboard» | after merge + migration |
| §18 | Customer distribution (needs consented location data), visibility radius, featured shops on the map | P2 | ⬜ | | | |
| §20 | Referrals overview: invitations with state from the existing rules (qualified / waiting for first payment / not eligible: same owner, System plan, deleted, refunded), totals, free months given by kind, top inviting shops with codes; rules unchanged; reward review existed | P1 | ✅ | `AdminCoupons.tsx` (ReferralOverview), migration `admin_referral_overview` | DB test «referral overview» | after merge + migration |
| §19 | Marketing: notices (schedule, templates, cancel), coupon campaigns and banners exist; still to do: sign-up source / UTM tracking and conversion, notice delivery stats | P2 | 🟡 | | | |

## Phase 5: Support

| # | Task | Priority | Status | Files | Tests | Live |
|---|------|----------|--------|-------|-------|------|
| §21 | Support desk: ticket number, category, priority, assignee, 6 stages kept in step with the customer's open / resolved, internal notes, ready replies (editable by RPC), search and filters, first-response and resolution report; customer side unchanged | P1 | ✅ | `AdminSupportDesk.tsx`, migration `support_desk` | DB test «support desk» | after merge + migration |
| §21 | Ready-replies editor screen | P2 | ✅ | `AdminTemplates.tsx`, `AdminSupportDesk.tsx` | e2e `admin-templates`; DB test «support desk» | after merge (no migration) |
| §21 | Attachments | P2 | ⬜ | | | |
| §23 | Support chatbot management | Cancelled by owner 2026-12-13 | Removal pending CI/release | Bot-specific screens removed; historical FAQ data and RPCs preserved; support desk remains. | `e2e/workflows.spec.ts` | after green CI and rollout |
| §22 | Shop support session: chosen length 5–60 min (auto end), owner notified + banner on the desk while it runs + owner can end it, every view audited (`support_view`), session history; still read only, no money figures, no password, fresh 2FA | P1 | ✅ | `AdminShopSupport.tsx`, `barber/page.tsx` (SupportSessionBanner), migration `shop_support_session_controls` | DB test «shop support session controls» | after merge + migration |

## Phases 3 to 6 (rest)

Not started:
support session (§22), analytics (§27),
tasks (§28), system health (§29), AI assistant (§30), performance/security review (§31), final QA (§34).
Several already exist in part (roles with 2FA, audit log tables, coupons, campaigns, notices, support tickets,
support sessions, feature flags, maintenance switch): each phase starts by listing what exists so nothing is rebuilt.

## Decisions taken

- Hard delete keeps the database checks (permission `accounts.delete`, fresh 2FA, no branches) and the audit row;
  only the typed name is gone (owner §9).
- Prices, limits and offers are not changed by this work (owner §11, §12).
