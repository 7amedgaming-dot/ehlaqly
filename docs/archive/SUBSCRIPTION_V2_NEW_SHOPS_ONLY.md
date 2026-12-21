# Subscription V2 — new shops only (owner decision, 2026-12-16)

> **Superseded 2026-12-17 by the owner:** every existing shop now moves to V2 at the same price, with tiered discounts on the bigger plans. See `20261217211307_subscription_v2_tier_discounts_move_existing_shops.sql` and SUBSCRIPTION_V2_PLAN.md. The rest of this page is history.

**Status: approved product requirement, legacy cutover guard implemented in #547, new-shop rollout still disabled.** This supersedes the prior automatic legacy cutover plan in #501 and any earlier same-price migration approval.

## Enrollment implementation (#501)

Migration 20261216033824 stores private, immutable registration markers. No existing rows are updated. The atomic boundary is the shared lock on the gate during insert versus the exclusive launch update. Leave both switches off. A future launch migration must remove enrollment_not_launched and set enroll_new_shops in one transaction only after all paths use is_v2_shop. Pause by turning off enrollment, retaining existing markers. A branch follows its billing root even when linked after registration. Never use the child marker directly. The original global v2_enabled switch cannot safely be used for launch.

## Per-shop routing (#501)

Migration 20261216041724 replaces every global `v2_enabled` check in the billing paths with `subscription_v2.is_v2_shop(shop)`: `plan_quote_for`, `plan_change_quote`, `plan_checkout`, `billing_tick` renewals (through the private `subscription_v2.shop_plan_quote`), `require_downgrade_staff_limit`, `scheduled_staff_limit`, `plan_for_shop_at`, invoice version capture/guard, `record_paid_period`, `quota_addon_order`, `take_tickets` and `book`. The shopless `plan_quote` is legacy only. Left on the global switch on purpose: the cancelled legacy cutover helpers (`capture_legacy_candidates`, `same_price_destinations`, `run_cutover`) and `transition_notices_tick`. Remaining before launch: signup catalog for new shops, admin views and the launch migration.

## Offer terms (#501)

Migration 20261216044716: `subscription_v2.offer_revision` / `offer_plan` read the selected `offer_versions` revision with no comparison to `public.plans`. `shop_plan_quote`, `capture_invoice_version` and `plan_for_shop_at` (when no paid or pinned terms exist) use them for enrolled shops. `selected_offer_revision`, which required the plans row to equal the snapshot, is no longer called. Next: V2-only keys under the plans foreign keys and a catalog filtered by enrollment.

## Catalog (#501)

Migration 20261216045849: `plans_public` returns the selected offers to the owner of an enrolled shop (quotes from `plan_quote_for`) and to visitors once `enroll_new_shops` is launched; otherwise the unchanged legacy query. The launch migration must also add `plans` rows for V2-only keys (`startup`, `plus`, inactive so legacy shops never see them) because `subscriptions`, `invoices` and drafts reference `plans(key)`.

## Launch readiness (#501)

**Launched by migration `20261216055527_subscription_v2_launch_new_shops.sql`** (owner go-ahead 2026-12-16: «شغلها», then «Launch on current screens», i.e. before the #368 redesign). It adds inactive, hidden `plans` rows for `startup` and `plus`, selects the six approved offers (startup/start/plus/pro/chain rev 2, system rev 3) and opens `enroll_new_shops`. The DB test suite loads every migration except this one and runs it inside a rolled-back transaction: existing shops, plans rows, subscriptions, invoices and the owner catalog stay identical; a new shop is enrolled and quoted 300/500/1000/2000/5000/150 EGP (Plus yearly 10000, System Only 20 staff). Rollback: `update subscription_v2.release_gate set enroll_new_shops = false` stops new enrollments; already enrolled shops stay on V2.

Readiness before launch:
- [x] Business includes 3 shops (20261216051757): `plan_versions.included_shops` is not read anywhere; `branch_fee_lines` would charge a new Business shop for its first two branches.
- [x] Plan rank (20261216052055): `plan_change_quote` and `require_downgrade_staff_limit` compare `plans.sort` (legacy order). V2 order is startup 1, start 2, plus 3, pro 4, chain 5, so upgrades and downgrades would be misclassified for enrolled shops.
- [x] Trial plan choice (20261216052317): `shop_choose_tier` reads the active `plans` row, so an enrolled trial shop cannot pick startup/plus and gets legacy row checks.
- [x] Other direct `plans` readers reviewed (20261216052317): `my_shops` now uses `plan_for_shop`; `shop_plan` already did. `plan_status`, `plan_invoice`, `plan_payment_history` read only the plan name: the launch rows give `startup`/`plus` their V2 names, and shared keys keep their legacy names (System Only shows «سيستم» instead of «سيستم فقط»). `require_feature` names the first legacy plan with the feature in its upsell text (cosmetic). `invoice_quote_core` reads the invoice only.
- [x] App wording exists for every V2 key (`PLAN_COPY` in `catalog.ts`). The owner chose to launch on the current screens; the #368 redesign follows (PR #562).
- [x] Owner approval of the offer list (2026-12-16). Release: Staging, backup, Production, verification (see HANDOFF).

## Invariant

V2 must be offered only to shops created after the controlled V2 launch boundary. All shops existing before that boundary remain on the full legacy experience without any change to their plan key, recurring price, limits, feature access, paid/trial/grace entitlements, billing periods, renewal behavior, invoices, discounts, coupon/referral rights, branches or existing reservations. This includes shops currently in trial or without an active subscription. Never infer eligibility merely from subscription creation/renewal time.

## Explicitly forbidden

- Do **not** call `subscription_v2.run_cutover(true)` in Production: it updates existing subscriptions and violates this owner decision.
- Do not bulk remap `pro → plus`, `start → basic`, `chain → business`, or `system → system` for any prelaunch shop.
- Do not simply flip `subscription_v2.release_gate.v2_enabled`: existing gate-aware code paths may change old-shop behavior globally.
- Do not edit existing invoices, subscription periods, plan prices, branch limits or entitlement snapshots to achieve rollout.

## Required engineering work before enabling

1. Persist a server-controlled, immutable V2 eligibility/cohort assignment at new shop creation; prelaunch shops must default to legacy, including trial, deleted/restored, branches, and shops created during rollout. Define the atomic launch boundary and rollback policy. Do not rely on client flags or timestamp-only inference.
2. Make plan catalog, plan quotes, checkout, invoice settlement, renewals, quota, feature checks, branch entitlements, grace, discounts, admin operations and background jobs cohort-aware; old shops must stay on legacy paths regardless of the global gate.
3. Ensure public signup presents approved V2 prices for new eligible shops while existing shops see their unchanged legacy plan and limits. Keep System Only outside customer discovery.
4. Add regressions for existing-shop unchanged subscription, old Pro key, existing trial and paid shops, branch and renewal, pending/paid invoices, concurrent shop creation and gate switch, V2 new-shop checkout, rollback and isolation. Test in Staging, run exact-head CI, perform backup/restore drill and obtain deployment readback.
5. Only after these conditions pass, deploy via an isolated PR and approved release procedure. Production remains OFF until then.

## Verification / traceability

Owner instruction: «متعملش اي حاجة ف المحلات القديمة» followed by «ايوا نفذ». GitHub issue #501. The existing Staging rollback-only cutover rehearsal tested the **old** migration approach; it does not prove this new-shop-only requirement. Previous migration `20261216000500_subscription_v2_cutover.sql` may remain installed on Staging but must not be executed for activation.
