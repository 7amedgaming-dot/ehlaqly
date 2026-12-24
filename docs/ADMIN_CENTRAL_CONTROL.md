# Central administration — owner scope

Owner request: central appearance control, shop activity and response history, configurable inactivity/non-response restrictions, and lists/actions for frozen shops and blocked accounts.

## Delivery and acceptance

- [ ] AC-01 Central appearance: existing platform permission and recent MFA; audited configuration, preview/apply, release to personal preferences. Apply to connected clients and refresh on reconnection; preserve personal settings. Offline/old app versions must be reported as unknown, not updated.
- [ ] AC-02 Activity evidence: record authenticated foreground use with server timestamps and throttling. Distinguish last app activity from last sign-in, last booking and last sale. Installation is an observed client signal; uninstall is unknown, never inferred from silence or expired notification tokens. Partly live since 2026-12-23 (#781): one row per account per Cairo day (`activity_days`), written only while the app is on the screen. Live since 2026-12-24 (#854), not yet seen signed in on production: the admin's shop page shows the last day the owner or the team used the app, beside the last sign-in, booking and sale, and says when the shop is frozen (`20261224041233_admin_shop_last_use.sql`). Not built: the hour of the last use (the records keep days only, for privacy) and the installed-app signal.
- [ ] AC-03 Shop response report: accepted/rejected/expired-without-response totals and rates for a specified period. Define denominator using actionable requests, excluding customer cancellation, duplicates and still-pending requests; avoid counting a group repeatedly. Provide a per-shop event history.
- [ ] AC-04 Rule configuration and dry run: inactivity interval, observation window, minimum eligible requests, non-response threshold, warning/grace interval, exemptions, enabled flag. Start disabled; no arbitrary live thresholds. Built and live 2026-12-24 (#815, «قواعد المحلات»), watching only: there is no enabled flag because nothing is enforced; AC-05 adds it with the 72-hour and 48-hour steps. Opened signed in as an admin on production.
- [ ] AC-05 Enforcement: server-side scheduled evaluation, idempotent restrictions with recorded rule version and evidence. Freeze discovery/new bookings only; preserve existing bookings, owner access, paid terms and historical data. Keep automatic restrictions separate from manual bans; lifting one must not lift the other. Built and released 2026-12-24 (#837): `shop_rules_enforce()` after the daily run, table `shop_freezes`, switch `app_settings.shop_rules_on` (off). A freeze acts through `shop_listed()`. The waiting times (72 hours, 48 hours and 3 requests, third freeze in 30 days) are fixed in SQL, not settings.
- [ ] AC-06 Central review: frozen shops and blocked accounts, reason, source, timestamp, responsible actor, expiry and evidence. Permission-checked freeze/unfreeze/ban/unban, confirmation and audit; explicit choice whether unfreezing exempts a shop or permits reevaluation. Shops released 2026-12-24 (#837): «محلات متجمدة» in «قواعد المحلات» lifts with a reason, with or without an exemption, and shows the owner's appeal. A blocked customer is still handled in «اعتراضات على الغياب».
- [ ] AC-07 Acceptance: unauthorized access, stale sessions, concurrent/repeated actions, threshold boundaries, reopened app, offline behavior, role/branch isolation, Arabic/English and mobile. Staging verification, backup before schema rollout, then deployment and production verification. Shop rules, 2026-12-24: tested for limits on the exact day and percentage, repeated presses, a shop that comes back after a warning, one shop against its branch, owner against manager and stranger, grants, and Arabic screens at 320 and 1280 px. This found that a warning showed the numbers of the day the limit was reached; fixed in `20261224022817_shop_rules_fresh_numbers.sql`, which also keeps the daily run and the switch apart (released 2026-12-24, #849). Still open: a real warning or freeze on production, and the appearance control (AC-01).

## Existing implementation to reuse

- AdminFlags: feature switches, maintenance, rollout, config history and rollback; admin_set_flag requires platform permission with sensitive-action verification.
- PrefsProvider: local/account preferences only; no central appearance override yet.
- AdminShopDetail: owner last sign-in, last booking/sale, bookings/reviews/notes/audit tabs. These are not foreground-app activity.
- Account suspension and shop hiding/suspension already exist. Inventory their current RPC permissions and effects before extending them.
- Separate pending PR #652 adds Liquid Glass; integrate only after its own validation/merge.

## Current checkpoint

Worktree: C:/Users/Mohamed/.codex/worktrees/ehlaqly-central-control/ehlaqly.
Branch: feat/admin-central-appearance, based on main 6118448.
Superseded: AC-01 was merged in #656 (`AdminAppearance.tsx` in «المفاتيح والصيانة»). Earlier note: AC-01 implemented locally: central appearance uses existing audited admin_set_flag, remote sync, offline cache, preserved personal settings, and locked appearance controls. Validation is in progress; no migration or live policy has been activated.
Next: implement AC-01 using existing audited configuration, then AC-02/03. The owner approved the thresholds below. AC-02/03 must supply reliable evidence before any automatic restriction.

## Approved defaults

Owner approved these defaults and implementation. Enable enforcement only after tests, staging and verified rollout.

- Inactivity: warn after 7 consecutive days with no authenticated foreground activity by the owner or active authorized staff. Freeze discovery/new bookings after 14 days, with at least 72 hours since the warning. Legacy shops with no reliable activity history enter observation at rollout; never treat unknown history as inactivity.
- Non-response: evaluate a rolling 7-day window, with at least 10 eligible online request groups. Warn at 40% unanswered expiry; freeze at 60% only if still above the threshold 48 hours after the warning and at least 3 additional eligible requests completed after it. An explicit rejection is a response, not non-response. Customer-cancelled, duplicate, future/unexpired requests and confirmed system outages are excluded.
- Only actionable requests delivered during the shop's declared availability qualify. Count a booking group once. Approved leave, planned closure and administrator exemptions pause evaluation. New shops receive 7 days of observation.
- Record every decision with rule version, observation window, numerator, denominator, timestamps and warning delivery evidence. If evidence is missing or inconsistent, flag for admin review instead of freezing.
- First inactivity freeze can be lifted after an owner resumes the app and confirms readiness to receive bookings. Response-related freezes require admin review. Three automatic freezes in 30 days require admin review for subsequent reactivation; no automatic account ban.
- Manual bans/suspensions remain separate, require a reason and the appropriate permission, and can only be removed through an authorized admin action. Lifting an automatic freeze must never clear a manual ban.
- Preserve existing appointments, paid subscription terms, records and owner access. Freeze affects discoverability and new online requests, not account ownership or data retention.
- Configure thresholds, observation period, warning delay, minimum volume, exemptions and enabled status centrally. Preview affected shops before enabling. Defaults stay OFF until owner approval, tests and staging verification.
