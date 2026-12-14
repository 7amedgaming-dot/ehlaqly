Last verified 2026-12-14 (Africa/Cairo). Canonical repository: `7amedgaming-dot/ehlaqly`. `main` is `6e67203` after PR #430 (A3.4 part 1). **Railway Staging and Production both run `6e67203`** (production deployed by «Deploy latest commit»; it also ships #427 Arabic digits and #428 gallery). Migrations `20261214041803_shop_public_code.sql` and `20261214043512_shop_code_show_and_search.sql` are applied on both (0 pending); backups `49212325613` and `49215410226` taken before each production migration. Uptime `49216913275` passed. A3.1 verified (#425), A3.3 done (#426), A3.4 part 1 done (#430).

## The goal

Complete the approved Ehlaqly 2.0 requirements and Smart Home A–F while preserving approved plans, pricing, entitlements, historical records and customer bookings. Use one phase/PR at a time; never push directly to `main`.

## Where things stand

- **GitHub Actions + visibility (2026-12-14):** included Actions minutes ($12) ran out and the owner's card was declined, so every job refused to start. Owner approved making `7amedgaming-dot/ehlaqly` **public** (history scanned first: no real secrets; test emails and the support/WhatsApp numbers are visible). Done from the owner's browser; Actions now free. #455 (`6b0b11a`): CI skips docs-only changes, no re-run on labels, one build per run (inside e2e), `.next/cache` + Playwright cache, Landing WebKit PRs only, uptime every 3 h. Main CI `49332439384` green; backup `49333327683` green. #451 (`aaf724d`, V2 paid version through grace) applied staging then production (rollback SQL kept at `D:\ehlaqly-rollback\20261214153533_rollback.sql`; production had 0 V2 paid periods). Note: #451 merged with `check` blocked by billing (static + e2e had passed on its head). `gh` here is `mediazone2025-web` (push only); visibility/admin changes need the owner account.

- **Subscription V2 commercial round (2026-12-14):** #438 System Only draft revision 3 = 20 staff / 20 chairs (migration `20261214052723`; production got it from another session's run 3 s before staging, no backup before it; draft-only row). #441 owner decisions recorded (add-ons, anniversary cycle, 70/90/100% alerts, features follow source plan). #446 anniversary quota cycle (`20261214054128`): staging rollback-only run of migration + `scripts/subscription-v2-quota-checks.sql` PASS, then staging, backup `49222460541`, production. Both DBs: gate off, 0 offers, 0 `quota_usage` rows, no `quota_month` columns, no API read. No app code changed since production `c2c00af`, so no Railway deploy needed. Next V2 step: paid-period lifecycle (grace/rewards, scheduled downgrade, branch inheritance, proration), add-on purchase flow, UI/admin, cutover plan for current subscribers' calendar-month usage.

- Owner approved EHLAQLY ADMIN OS 4.0 on 2026-12-14; see `docs/ADMIN_DASHBOARD.md`. First candidate A4-01/A4-02: preserve #books and books permission, label السيستم, Cairo date presets, guard expense input and concurrent clicks; isolated E2E added. No new financial ledger or schema, no live financial writes; CI and release pending. Server-side idempotency, manual revenue, treasuries, accounting reconciliation and advanced metrics remain subsequent phases.

- **Commercial execution — owner confirmed 2026-12-14:** PR #432 updates marketing order completion through WhatsApp. Six private V2 revision-2 draft prices, annual quotes, staff/booking limits and included shops verified in both databases; V2 remains OFF, zero offers selected. Owner approved Plus, annual 10x, staff 2/5/10/15/50/20 (System Only 20 staff + 20 chairs as draft revision 3; live plan unchanged) and extra branch 1500/15000 for new subscriptions; round 2 the same day: add-ons 10/100…500/1500 approved, monthly counter resets on the subscription anniversary day (built for the gated V2 path in `20261214054128`; legacy stays calendar month), 70/90/100% alerts approved, advanced features follow the source plan for now; existing paid/pending terms remain protected. Continue paid-period lifecycle, quota, branch and cutover acceptance before activation. Marketing tax and higher verification duration remain provisional. Earlier CI 49215074528 green; updated main integration requires new CI. #430 merged; its rollout must be verified before the next release.

- **A3.1 verified (2026-12-14):** read-only catalog check of production and staging found every critical refactor fix live (grants, reminders, race locks, indexes, push retry cron, alias guard, live-session check, deleted-shop guard, Location 2.0, RLS on all tables, V2 gate off). Table and residuals in `docs/ADMIN_3_MASTER_PLAN.md` «تحقق A3.1». Residual with no live effect: `supabase_admin` default ACL in `public` still grants anon/authenticated (all 802 public functions are owned by `postgres`).
- Other people's unmerged branches exist: `feat/offline-nearby-reopen` (7 ahead), `feat/ehlaqly-unified-account` (10 ahead), `feat/v2-account` (1 ahead, checked out in `D:\ehlaqly` with uncommitted edits). Don't touch them.
- Smart Home A–E are merged and deployed. F remains open pending authenticated/device acceptance. PR #418 is live on `554bb89`; it defers barber desk JS and covers Business branch/Startup barber-role behavior, with about 16% less signed-out `/barber` gzip JS. Staging/Production public route smoke passed; authenticated visual review did not.
- PR #422 fixed 20px horizontal overflow in the admin header at 320px. Local responsive shell/home E2E passed at 320/375/768/1024/1440/1920 across RTL/LTR and light/dark. Exact-head CI/WebKit and post-merge CI/landing WebKit all passed. It is not full A3.2 coverage of lazy admin sections.
- PR #423 refreshed the AI handoff and tracker; post-merge CI passed. Main `a110a30`; Desktop clone is clean and synced.
- Railway remains healthy on app SHA `554bb89`; #422/#423 have no schema changes and were not deployed.
- #356 stays P0/open: synthetic email lifecycle, deletion scheduling, and stale-token checks passed, but actual provider identity retirement and same-provider OAuth re-registration are unverified. No real accounts were changed.
- #368 remains deferred; keep Subscription V2 OFF and commercial terms unchanged.
- Launch gates remain: authenticated Staging walkthrough, native device QA, complete Admin 3.0 review (including its gate and A3.1 evidence), owner-controlled OAuth/auth settings, backups/restore/rollback, and safe removal of script test data only after the approved backup/review.

## Waiting on another phase

| Requirement / item | Waits for |
| --- | --- |
| Issue #368 | Subscription V2 catalog and checkout readiness plus explicit commercial approval. |
| R9.5 / R26.3 | Owner access to Google/Supabase identity settings and admin MFA enrollment. |
| R27.8 / R30.1 / R31.2 | Staging acceptance, backup/restore and rollback readiness, and owner release approval. |
| Auth rate limits | Dashboard access for Supabase project `gpqklmywdycqwcrxexgv`; nonce CSP stays intentionally deferred. |
| Admin Dashboard 3.0 A3.1–A3.11 | Refactor/security gate, A3.1 evidence, A3.3 before A3.4, and owner money rules for A3.6/A3.7. |

## Files involved

- Admin responsive: `src/app/globals.css`, `e2e/admin-responsive.spec.ts`, `docs/ADMIN_3_MASTER_PLAN.md`.
- Smart Home/release: `docs/BARBER_SMART_HOME_PLAN.md`, `docs/MASTER_EXECUTION_TRACKER.md`, `docs/MASTER_REQUIREMENTS.md`, `docs/REMAINING_EXECUTION_PLAN.md`, `docs/ROLLBACK_PLAN.md`.
- Auth/security: GitHub issue #356, `docs/refactor.md`, `docs/REFACTOR_HANDOFF.md`, Supabase migrations and `src/lib/db.billing.test.ts`.
- Continuation: `AI_CONTINUE_PROMPT.md`, this file, `docs/PROGRESS_TRACKER.md`.

## What changed (this round)

- **PRs #448 (`a75af5b`) and #449 (`a67c48e`) merged, English visitors (R3.5):** live sweep of public routes in English and dark mode (375 px). (1) `/s/[slug]` threw React #418 in English: prices (#448) and the shop code (#449, found by `next dev` after #448 went live) read `<html lang>` while React hydrates in Arabic; they now follow `prefs.lang` (`fmtNum`, `fmtCode(n, lang)`). (2) `/barbers`, `/app`, `/privacy`, `/terms`, `/area/*` are Arabic only by design but flipped to LTR under English; their roots now set `dir="rtl" lang="ar"`. E2E: `e2e/shop-ssr.spec.ts` (English hydration + shop code), `e2e/arabic-only-pages.spec.ts`. No migration; `db-migrate.cjs --check` shows nothing pending on either database. Production deployed `a67c48e` from Railway; live check in English: shop page has no #418, Arabic-only pages read RTL, `/api/health` ok. Rule for new code: in a server-rendered client component, format with `prefs.lang`, never `uiLocale()`. Note: `next dev` appends a block to `AGENTS.md`; don't commit it.

- **PR #440 merged (`94a41bc`):** live sweep of 13 public routes at 320/768 px found one overflow: `/s/[slug]` scrolled 22 px sideways at 320 px (booking steps). Fixed with `minmax(0, 1fr)` and a stacked step under 360 px; E2E fails before and passes after. Staging runs `94a41bc` and shows 0 px overflow at 320. **Production live (2026-12-14):** migration `20261214052730` (#437) was applied on production by its own session after backup run `49220879848`; `db-migrate.cjs --check` shows nothing pending on either database. Production then deployed `c2c00af` (includes #440). Live checks at 320 px: shop page 0 px overflow, steps «١ الخدمات · ٢ الميعاد · ٣ التأكيد», prices «٦٠ جنيه», explore 0 Latin counts, `/api/health` ok.
- **2026-12-14 review round (UI):** PR #427 merged as `476df2f`: `translate()` now writes every number placeholder in the screen's digits (Arabic-Indic in Arabic), and raw prices on the shop page, booking steps, barber requests, receipts and admin booking detail use `uiLocale()`; live explore/shop pages mixed «٥٦ محل» with «1 كرسي فاضي» / «من 30 جنيه». PR #428 merged as `07b89a1`: shop gallery dots are 28 px tap targets (were 10 px), swipe changes the photo, `aria-current` (new `e2e/shop-gallery.spec.ts`). Exact-head CI green on both; local Playwright 74/74. No migration. **Deployed 2026-12-14:** follow-up PR #433 (`91ba926`, explore card price, desk request total, receipt discount) merged after exact-head CI; main CI passed. Staging auto-deployed `91ba926` and was checked (explore digits all Arabic, shop prices Arabic). Production deployed `91ba926` from Railway «Deploy latest commit» after `db-migrate.cjs --check` showed every migration applied on both databases (includes #430 A3.4 and #432 from the other session). Live checks: `/api/health` ok, explore «٥٦ محل · ١ كرسي · ٥ جنيه», shop prices «٦٠ جنيه», gallery dots 27 px.
- For A3.4: a shop code passed to `t()` as a **number** now shows in Arabic digits on Arabic screens; pass it as a string if it must stay Latin.
- Still mixed: fixed digits written inside Arabic source text («كود من 6 أرقام», «آخر 30 يوم») stay Latin; a separate pass if the owner wants them Arabic.
- `database-types.test.ts` fails only on a Windows CRLF checkout (git blob differs); CI on Linux passes.
- PR #422 merged as `90c4062`; added small-screen wrapping for admin account controls and responsive shell/home E2E. Exact-head CI `49177950315`, Landing WebKit `49177950400`, post-merge CI `49178320459`, Landing WebKit `49178320510`, and focused local E2E passed. Typecheck passed; lint had zero errors and 154 existing warnings. No migration/deploy.
- PR #423 merged as `a110a30`; updated execution tracker and AI continuation notes. Post-merge CI `49179508820` passed.
- Desktop clone `C:\Users\Mohamed\Desktop\احلقلي\Ehlaqly-Complete-2026-12-12` is clean at `a110a30`.

## What failed and why

- An exploratory attempt to navigate every admin tab with the generic E2E fixture reached the app error boundary because generic `[]` RPC replies do not satisfy all lazy sections. Fixed in A3.2 (2026-12-14): `e2e/admin-fixtures.ts` gives each section realistic replies, and `e2e/admin-responsive.spec.ts` now covers all 13 tabs.
- A Staging authenticated browser review timed out before submitting credentials; no authenticated session was created. Do not claim authenticated or native-device review passed.
- No application failure or migration issue was found in PRs #422/#423.

## Next step

- **A3.4 done (2026-12-14):** part 1 #430, part 2 #437 (`dee8b92`, migration `20261214052730_shop_code_on_bookings_receipts_support.sql`, applied staging then production after backup `49220879848`; Railway production on `c2c00af`). **Next: A3.2** (per-section admin responsive fixtures), per the order in `docs/ADMIN_3_MASTER_PLAN.md`.
- Several sessions merge to `main` at the same time: before applying migrations re-pull `D:\ehlaqly-main`, and expect to rename a migration (`new-migration.cjs`) if another one lands first.
- Admin OS 4.0: A4-01/A4-02 merged (#434 → `89fd675`, no migration). A4-05 part 1 (expense void reason, idempotent add, immutable expense rows) merged #439, migrated staging + production, deployed `ad052a5`. A4-04a ledger design + read-only dry run: `docs/ADMIN_LEDGER_DESIGN.md`, `scripts/ledger-dry-run.cjs`. A4-04b ledger schema `20261214205326_platform_ledger.sql` on `feat/admin-os-ledger-schema` (tables + internal post + `admin_ledger`; only treasury `unassigned`, no postings). Next: A4-04c hook postings into settle_invoice/refunds/expenses; real treasuries and opening balances still wait on the owner (§5 of the design). See `docs/ADMIN_DASHBOARD.md`.
- From this machine, curl to ehlaqly.com sometimes times out at TCP connect (21 s) while GitHub Actions Uptime passes: a local network issue, not the site.
- Migrations are applied from the clean `main` worktree `D:\ehlaqly-main` (the `D:\ehlaqly` checkout is someone's `feat/v2-account` with uncommitted edits).
1. Continue the approved remaining execution plan from current `origin/main`; check README Before launch and phase gates. Keep changes to one phase/PR at a time and update the handoff on that PR.
2. GitHub Actions was blocked by billing on 2026-12-14 from ~15:37 UTC; it was fixed the same day (CI, nightly backup and Uptime green again by 20:27 UTC). The owner approved merging #453 without the aggregate `check`; that approval does not carry over.
3. A3.2 done at section level and deployed (#453 `4cb4ad5`).
4. A3.8 part 1 (shop 360° tabs, `admin_shop_activity`) is in its own PR; its migration must go staging then production after merge. A3.10 waits for A3.9 (#460, another session) because both change the admin home and `admin_stats`. Still not covered: open detail panels (shop, booking) and dialogs at 320px. Next in order: A3.9.
3. Keep #356 open until a genuine owner-controlled Staging provider identity proves retirement/re-registration. Never use customer identities or request passwords/OTP in chat.
4. Full launch remains blocked by authenticated Staging/device acceptance and owner/external controls; never mark launch-ready without the required backup/restore/rollback gate and owner's release approval.
