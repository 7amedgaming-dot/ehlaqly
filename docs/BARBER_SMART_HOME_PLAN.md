# Barber Smart Home — approved development plan

Owner approval: 2026-12-12. Use concept 3 (combined mobile and desktop Premium Smart Dashboard), retaining the current Ehlaqly identity, genuine data, Montserrat Arabic, existing light/dark tokens, RTL/LTR and responsive navigation. Mockup numbers and photographs are illustrative, not production content.

## Implementation packages
- [x] A — Existing system dashboard: responsive Bento layout, today's operational counters, actionable next scheduled booking, live chair overview from existing shop_state, prioritized quick actions, alerts and existing financial period cards. Preserve prominent setup tiles, shop switch, existing booking sheet, permission gates, unbilled booking workflow and money mask. No new RPC or pricing changes. Regression tests on real response shapes, empty data and mobile width.
- [ ] B — Simplified plans: dedicated Home navigation and landing policy for Startup/Basic using existing requests and permitted summaries. Preserve requests and saved-page behavior until navigation is explicitly tested; System Only must not show customer-marketplace features. Derive every entitlement from live server contracts, not mockup labels or unreleased pricing.
- [ ] C — Personalization: use existing card ordering/hiding and saved favorite sections; extend to home shortcut and module preferences without bypassing access rules. Distinguish simple/advanced presentation from plan tier.
- [ ] D — Booking timeline and actions: show correct scheduled date, real status and assigned staff; authorized existing arrival/start/chat actions only when state permits. Full timeline and countdown with Cairo timezone; never invent a booking or a photo.
- [ ] E — Business growth and insights: existing QR/referrals, marketing entry points, accurate period charts and rules-based recommendations from sufficient authorized data. No external paid AI or invented analytics. Reuse existing endpoints; new scoped RPCs only when necessary and test their permissions.
- [ ] F — Verify all plan/role combinations, financial privacy, branch switching, mobile/desktop, RTL/LTR, dark/light, accessibility, no regressions, measured bundle/request count; CI, squash merge, staging, production smoke check and update all tracking documents.

## Phase A acceptance
- Setup guide remains first and retains its progress, dismissal and large tiles.
- Numbers, upcoming items and chairs come from existing shop_dashboard and shop_state; no invented totals and no extra polling channel for chairs.
- Only permitted actions are rendered; existing server remains the authority. No change to approved commercial terms.
- No duplicate next-customer row, no fabricated empty/loading data, no horizontal overflow.
- Keep existing home numbers personalization, mask, quick booking and billing.
- Mark completed only after exact-head CI, merge and deployed verification.

Other active work at planning time: PRs #358, #359, #360, #362, #363. Coordinate with these branches; do not overwrite their changes or bypass CI. This new UI request does not close outstanding refactor/security/subscription work.

## Work checkpoint — 2026-12-13
Package A is merged as #364; exact-head CI passed and both current Railway deployments contain its merge commit. Package B is implemented in #384. The branch has been synchronized with latest main; a hard System Only exclusion and regression assertions for referral and shop sharing were added. No database or pricing changes. Awaiting exact integrated-head CI, merge and staged rollout before marking B done.

## Work checkpoint — 2026-12-12
Package A coded on `feat/barber-smart-home`: theme-token Bento grid, operational counters, permission-filtered next appointment and remaining booking list, chair cards from existing state including break/out-of-service, alerts, existing setup guide and financial/quick actions retained. Added bilingual strings, two helper tests and isolated Playwright workflow. Not yet CI-verified, merged or deployed. No DB change. Package A still needs exact-head checks and runtime verification; packages B–F remain open. Existing dashboard opening behavior and commercial terms unchanged.
