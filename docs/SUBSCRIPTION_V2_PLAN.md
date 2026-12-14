# Subscription V2 — approved targets and staged implementation (R19/R20)
Registered 2026-12-12. Source: owner's Ehlaqly_Subscription_V2_ChatGPT.md and chat correction: Business 1,000 bookings per branch. This supersedes the old four-plan target for NEW subscriptions only when activated. It does not authorize changing existing subscriptions or pending invoices. Existing catalog is still live.

| Plan | Monthly EGP | Monthly people accepted | Staff | Included shops |
|---|---:|---:|---:|---:|
| Startup | 300 | 30 | 2 | 1 |
| Basic | 500 | 100 | 5 | 1 |
| Plus | 1000 | 300 | 10 | 1 |
| Pro | 2000 | 1000 | 15 | 1 |
| Business | 5000 | 1000 per shop | 50 per shop | 3 total (main + 2) |
| System Only | 150 | no online bookings | 20 | 1 |

**Owner approval 2026-12-14:** Plus, staff limits in the table, annual price = 10 monthly payments (3000/5000/10000/20000/50000; System Only remains 1500), and extra branch 1500/month or 15000/year approved for new subscriptions only, not activated. Owner later the same day: System Only 20 staff and 20 chairs (draft revision 3, migration `20261214052723`); the live `system` plan stays 5/5. **Owner decisions 2026-12-14 (round 2):** add-ons approved at 10/100, 25/200, 50/350, 100/600, 250/1000, 500/1500 EGP (match the draft rows in both databases); the monthly booking counter resets on the **subscription anniversary day**, not the Cairo calendar month (annual plans also reset monthly on that day), which the current code does not do yet and must be built before activation; 70/90/100% usage alerts approved; advanced features follow the source plan for now (Startup/Basic = `start`, Plus/Pro = `pro`, Business = `chain`, System Only = `system`), detailed split to be revisited. Verified actual draft quotes on Staging and Production. Remaining proposals: advanced feature split, add-ons 10/100 EGP, 25/200, 50/350, 100/600, 250/1000, 500/1500, expiry at monthly boundary and 70/90/100% notices. Confirm pricing, transition rules, and month boundary before activation. Existing implementation uses Cairo calendar months, not subscription anniversaries. Decide explicitly before changing that behavior; annual plans must still have monthly resets. Preserve existing launch offer, coupons, referrals, 7-day grace and payment proof flow, manual payments only. Verified 200 EGP/month and Verified Pro 1000/month with two-week labelled advertisement remain separate marketing items; paid placement is not evidence of verification. Do not change the existing Business queue entitlement: the new brief says no main queue tab, while the previous repo decision retains Pro/Business queue; resolve UI scope separately without removing access.

## Reuse and architecture
- Existing plans, plans_public, plan_quote, plan_for_shop, shop_entitlements, shop_plan_overrides, subscriptions and invoices are the integration surface. Do not introduce a parallel pricing system. Preserve legacy keys and historical invoices; design versioned entitlement snapshots with one catalog for new quotes and explicit effective version for existing subscriptions/branches. Distinguish public offer from a legacy plan still usable by current holders. Never patch live plans in place to roll out lower limits.
- Existing usage: shop_usage keyed by shop_id and Cairo calendar month; ticket_limit and take_tickets, book and acceptance path. Inspect live definitions and all overloads via db-map before editing. Count confirmed people once, not POS or manual walk-ins, group all-or-nothing; reject races atomically. Cancellations after acceptance remain consumed unless audited adjustment (proposal); pending requests cannot bypass quota. No new bookings at exhausted quota but existing confirmed bookings and desk continue. Show a neutral client message. Add-on ledger is branch scoped, idempotent, admin-approved payment only; no temporary paid credit.
- Branches: effective_subscription, branch_fee_lines, branch_fees_order, settle_invoice, branch_create, shop_branches, branches_overview and existing branch state/billing are reusable. Current system bills all children; included main + two children requires a versioned entitlement, deterministic included slots, concurrency-safe activation, paused/archived policy, invoice snapshot and grandfathering; do not let changing branch order waive payment or double-charge. Extra branches each get own quota and staff; no implicit pooling.
- Use existing plan change and downgrade worker checks, manual transfer validation and receipt uniqueness, invoice emails, 7/3/1 reminders. Ensure add-on settlement cannot trigger plan renewal or temporary activation. Preserve original invoice amounts and pending order terms; authorize by tenant and branch, admin platform permission and audit.
- UI: plans page and signup 3 steps, barber account subscription dashboard and branch calculator based on server quote, progress bars, add-on purchase, upgrades, payments, owner-only branch detail; admin plans/limits/versioning + audit; customer booking failure message; RTL/LTR and light/dark; no hardcoded business values in frontend. Preserve iOS companion checkout restrictions and System Only invisibility. 
- New SQL uses repo migration generator, generated type snapshot/fingerprint updates, RLS and grants (no public access to ledger). No new SECURITY DEFINER without explicit caller and tenant check; do not widen browser grants. Supabase advisors, isolated SQL tests and CI required.

## Execution gates
- [x] 01 baseline discovery and aggregate preflight: scripts/subscription-v2-preflight.sql; test report and handoff. No feature code completed.
- [x] 02a private versioned catalog and legacy catalog snapshot; six inactive proposed versions, ACL/RLS and immutable revision checks verified in rollback-only staging. Migration `20261212133125_subscription_v2_catalog.sql`; CI passed in #350; migration applied staging and production.
- [x] 02b-1 private legacy candidates: capture effective per-shop/branch terms including overrides; preserve first observed pending invoice quote; detect quote drift; gate V2 off; rollback-only staging assertions passed.
- [x] 02b-2a private period-bounded entitlement pins and gate-aware existing plan_for_shop lookup, including ticket_limit integration in the isolated gate simulation. Staging rollback assertions passed; full CI passed in #350; migration applied staging and production.
- [x] 02b-2b-1 private observed invoice-version snapshots on order creation, pending backfill and gated settlement drift guard. Full CI #355 passed; merged and applied to both DBs; Railway verified. Backup workflow includes private schema (new backup/restore drill pending).
- [x] 02b-2b-2a explicit versioned offer selection, private draft monthly/annual quotes and target revision capture at checkout; isolated staging simulation passed. No selected offers or activation; #357 merged, CI green, migration applied both environments.
- [x] 02b-2b-2b-1 paid settlement period capture and timestamp-aware entitlement/ticket limit resolution; tested actual settle_invoice with prepaid renewal and repeated settlement in staging rollback. Full CI/merge pending.
- [ ] 02b-2b-2b-2 reward/grace extensions, scheduled downgrades, immediate upgrades, branch inheritance, proration based on paid version, remaining direct catalog reads and atomic cutover reconciliation. Backup/restore and release tests. Gate remains OFF.
- [ ] 03 effective entitlement, plan keys/aliases, backend feature checks; no legacy regressions.
- [ ] 04 atomic quota ledger, cycle handling, pending/group/concurrent tests.
- [ ] 05 add-on catalog/payment/settlement/expiry/idempotency.
- [ ] 06 included branches and extra branch fees/activation/tenant isolation; server calculator quote.
- [ ] 07 upgrade/downgrade/renewal/legacy invoice and launch offer regression.
- [ ] 08 reminders and usage threshold notices.
- [ ] 09 signup/plan comparison, subscription, branches and customer UX.
- [ ] 10 admin configuration, permissions, audit, reports.
- [ ] 11 update help, bilingual copy, docs, all old references; regression build/CI.
- [ ] 12 transition approval, backup and restore test, staging acceptance, rollback, production authorization and verified release.

One focused branch/PR at a time per AGENTS.md. Phase 01 does not supersede or mark refactor work done. Recheck main, open PRs and refactor gate before phase 02. No price/limit/catalog mutation in either environment until an implementation PR is tested; no production activation before commercial approval.

### Quota capacity implementation (parallel while CI blocked)
- [x] Draft add-on option catalog, private month-bound credit grant foundation, atomic existing usage counter, group capacity refusal and 70/90/100 alert dedupe; rollback-only staging checks passed.
- [ ] Full CI, multi-connection concurrency, approved purchase/payment settlement and audited grant/reversal, UI, branch billing, cutover. QR counting and calendar-vs-anniversary basis remain policy decisions. No release.
