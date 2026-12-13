# Barber Smart Home — approved development plan

Owner approval: 2026-12-12. Use concept 3 (combined mobile and desktop Premium Smart Dashboard), retaining the current Ehlaqly identity, genuine data, Montserrat Arabic, existing light/dark tokens, RTL/LTR and responsive navigation. Mockup numbers and photographs are illustrative, not production content.

## Implementation packages
- [x] A — Existing system dashboard: responsive Bento layout, today's operational counters, actionable next scheduled booking, live chair overview from existing shop_state, prioritized quick actions, alerts and existing financial period cards. Preserve prominent setup tiles, shop switch, existing booking sheet, permission gates, unbilled booking workflow and money mask. No new RPC or pricing changes. Regression tests on real response shapes, empty data and mobile width.
- [x] B — Simplified plans: dedicated Home navigation and landing policy for Startup/Basic using existing requests and permitted summaries. Preserve requests and saved-page behavior until navigation is explicitly tested; System Only must not show customer-marketplace features. Derive every entitlement from live server contracts, not mockup labels or unreleased pricing.
- [ ] C — Personalization: per-person, per-shop module order and visibility; permanent «كل الأقسام»; preserve inaccessible slots; reuse up to eight permission-filtered favorite shortcuts; simple/full remains presentation-only. Merged on `main` (`#388` + search_path follow-up `#389`, `923c015`) with green exact-head CI (`#49043877988`). Migrations (`20261212224957_barber_home_modules.sql`, `20261213000100_home_module_helper_search_path.sql`) and staging/production rollout pending — keep unchecked until verified live.
- [ ] D — Booking timeline and actions: show correct scheduled date, real status and assigned staff; authorized existing arrival/start/chat actions only when state permits. Full timeline and countdown with Cairo timezone; never invent a booking or a photo. Implemented on `feat/smart-home-package-d` with migration `20261213005200_barber_home_timeline.sql`, unit/PGlite/E2E coverage; keep unchecked until CI, merge, migration and deployed verification pass.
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
Package A (#364) and Package B (#384) are merged. Package B merge commit: `08feb838af39c08da37770229023a2baf90b5d17`. Exact-head PR CI #49034415509 and main push CI #49034867631 passed: 87/87 Vitest files (821/821 tests), 56/56 Playwright E2E, TypeScript, lint, audit and production build. Railway Staging deployment `fe37caff-a626-4b27-a516-3c6a48653578` and Production deployment `171921a3-6f9d-4a73-874e-d7e772fc15e5` both report SUCCESS on the merge SHA; both services online, no Railway service issues. No database migration, pricing change or Subscription V2 activation.
System Only is explicitly excluded from marketplace UI even if a stale feature list includes `requests`; Basic/Startup can open the allowed Home summary from «المزيد» while preserving Requests as the default route.
Package C implementation checkpoint: PR #388 (`feat/smart-home-package-c`) contains the module preference RPC/migration and navigation-persistence fix. The exact-head CI listed above is green. Migration `20261212224957_barber_home_modules.sql` has not been applied; staging and production deployment are pending. No price, entitlement, customer-booking or Subscription V2 activation changes.

Separate staging-only operational issue: the account-deletion cron logs `Invalid API key` every minute; the same error existed on the previous staging deployment before this release, while Production has no matching error. Fix the staging Supabase service-role configuration separately; this is not introduced by Package B.

## Work checkpoint — 2026-12-12 (historical; superseded by the 2026-12-13 verification)
Package A coded on `feat/barber-smart-home`: theme-token Bento grid, operational counters, permission-filtered next appointment and remaining booking list, chair cards from existing state including break/out-of-service, alerts, existing setup guide and financial/quick actions retained. Added bilingual strings, two helper tests and isolated Playwright workflow. Not yet CI-verified, merged or deployed. No DB change. Package A still needs exact-head checks and runtime verification; packages B–F remain open. Existing dashboard opening behavior and commercial terms unchanged.
