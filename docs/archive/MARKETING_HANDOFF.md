# Marketing handoff

**2026-12-15 — marketing orders (branch `feat/marketing-orders`):** prices now live in `marketing_offers` (server); owners place an order (`marketing_order_create`, ref `MZ-<n>`, price/duration copied, idempotent, 5 open max), see «طلباتي التسويقية», cancel an unpaid new order, and continue on WhatsApp with the reference. Admin tab «طلبات التسويق» (perm `coupons`) records payment, status and dates; work can't start before payment; the owner gets a notification; `plans.edit` may edit package prices (new orders only). The old enquiry route and «سجّل استفسار» are removed.

**2026-12-15 (owner):** the paid-ads calculator and the `meta` enquiry kind are removed from the UI, `/api/marketing/enquiry` and `marketing-request.ts`. Only fixed packages at final, all-inclusive prices remain. Unified status: [`EHLAQLY_COMMERCIAL_V2.md`](../EHLAQLY_COMMERCIAL_V2.md).

2026-12-14 owner direction supersedes the proposed in-app checkout. Marketing customers complete order details and payment on WhatsApp. Package buttons now include the package, displayed EGP price and 30-day duration in Arabic/English messages. Campaign messages preserve estimated pricing. Existing optional saved enquiries remain available. Owner approved using current Vodafone Cash/InstaPay receiving accounts with separate marketing accounting. Application does not mark payments received from opening WhatsApp.

- Existing account screens already share AccountMenu and have a unified-account E2E suite; retain current controls and permissions.
- Added typed social packages (1500/3000/5000), fixed bundles (3000/6000/15000), daily ad budgets and integer-piastre quote function with unit tests.
- Quote rules are proposed: 30% commission discount, 14% catalog tax, minimum 150/day and 3 days. Confirm minimum campaign exception and tax before live orders. Safety caps 100000 EGP/day and 365 days are provisional.
- Not yet exposed in UI. Next: owner-only marketing entry, bilingual catalog, server-side pricing and order persistence with RLS, WhatsApp, admin configuration, verification and in-app ads, help center and full regression. No individual services or bundle calculator.
- No new migration or production pricing changes in this PR. Run CI before merging.

## Follow-up
- Added voluntary WhatsApp enquiries for fixed packages and ad estimates (no personal data, no order/payment claim).
- Added bilingual interactive steps to existing customer/barber guides.
- Pending: persistent orders and server authorization, verification and ad delivery, admin management, approved media hosting and PDF downloads, asset permissions and visual QA. Do not activate paid entitlements until server-side verification and payment review are implemented.

## Promotion preview
- Added separate bilingual catalog for VERIFIED 200/month, VERIFIED PRO 1000/14 local ad days, VERIFIED PRO+ 5000/30 Egypt-wide ad days, with unit tests.
- Preview only; hidden from staff, iOS and System Only. No badge activation, orders, targeting, or ad delivery. Verification periods for higher tiers remain unapproved.

## Request validation foundation
- Added typed marketing quote builder with catalog-derived prices, rejection of invalid inputs, and tests for forged amounts/status. No order persistence or checkout is wired yet.
- CI run 48987249053 failed without step details; job log retrieval for the previous failed run returned 404. Do not merge until a successful run for the actual final head is available.

## Persisted enquiry intake (interim)
- Added owner-authorized API, canonical quote calculation and explicit save actions. Enquiries use existing private support tickets with the existing request-key and rate limit; users can follow them under Support requests. No schema changes or live database changes were made.
- This is not the independent paid marketing order system; dedicated order lifecycle, payment, verification and campaign delivery still pending. Promotion offers remain previews.
- Added authorization, price-tampering and unavailable-promotion tests. CI must pass on final commit before merge.
