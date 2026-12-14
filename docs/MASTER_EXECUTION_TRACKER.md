# Ehlaqly Master Execution Tracker

Last verified: 2026-12-14 01:29 Africa/Cairo (2026-12-13 23:29 UTC)
Canonical repository: `7amedgaming-dot/ehlaqly`
Current `main`: `90c4062c79a3b19068ebd1d38c50487025f0f987` (PR #422; exact-head CI `49177950315`, WebKit `49177950400`, post-merge CI `49178320459`, and Landing WebKit `49178320510` all passed). Runtime code SHA: `554bb8988e81c2011b847432f6230429c630d0ed` (PR #418; exact-head CI `49172458415`, post-merge CI `49172921578` passed).
Staging deployment `a3c68b1f-6092-469d-b324-0e2952466ce2` and Production deployment `37174b93-eb23-40c1-8275-03d6d486083a` are SUCCESS/Online on runtime SHA `554bb89`, one replica each, no warnings or pending work. Staging `/`, `/api/health`, `/app` and Production `/`, `/api/health`, `/app`, `/ehlaqly.apk` returned HTTP 200. A single client-side health request timed out before reaching Railway; retries and Railway HTTP logs show 200. PR #420's docs-only SHA requires no deployment. Public Staging sign-in rendered, but authenticated review did not complete. No migration.

This tracker records only work supported by current repository, CI, Staging, Production, issue, or owner evidence. Recheck all live statuses before acting. `Blocked` means the owner or an external system must supply something; it does not mean the feature is complete.

## Release record

| Area | Status | Evidence | Remaining action |
|---|---|---|---|
| Hero backdrop and real app screen | Released | PR #403 removed pale card; PR #405 added real booking/dashboard/queue images; PR #405 CI `49064050684` and WebKit `49064050665` passed. Staging visual confirms screen image and devices blend without the card. | None for landing hero task |
| Landing install and SEO | Released | PR #404 merged as `d03d387`; CI `49063447301` SUCCESS; Landing WebKit `49063447269` SUCCESS. Latest Staging deployment `a9670602-f4c7-4424-8ede-acb9b212d387` and Production deployment `d83fa94c-d976-45d5-ad38-c890d53dfc78` SUCCESS on `60126cc`. | Public Google Play listing remains unconfirmed and explicitly inactive |
| Public smoke | Verified | On latest Production deployment, `/`, `/app`, `/ehlaqly.apk`, `/api/health`, `/login`, `/barber`, `/barbers`, `/terms`, `/privacy`, `/delete-account` returned HTTP 200; APK content type `application/vnd.android.package-archive`, 1,342,044 bytes | Continue broader launch acceptance below |
| Staging smoke and visual | Verified | On latest Staging deployment `/`, `/app`, APK and `/api/health` returned HTTP 200; live landing showed real app screen, APK and desktop-install actions below CTAs; card backdrop absent | Test device-specific install paths on native devices before claiming full device QA |
| PR #404 | Merged | `https://github.com/7amedgaming-dot/ehlaqly/pull/404` | None |
| PR #402 | Merged | Product demo and active plan comparison; previously green CI/WebKit | None |
| PR #405 | Merged | `https://github.com/7amedgaming-dot/ehlaqly/pull/405`; exact-head CI and WebKit passed | Native-device verification remains separate |
| PR #406 | Merged | Current release evidence and master tracker | None |
| PR #407 | Merged | `adc9933`; historical docs checkpoint for actual hero imagery and release status; exact main CI `49109904812` succeeded | Superseded by PR #410 current application release |
| PR #412 | Merged | Synthetic Smart Home preference/layout E2E: 4 combinations × 2 viewport widths; exact-head CI `49115057502` and main CI `49115454182` succeeded. Test/docs only. | Continue the full Package F acceptance matrix |
| PR #414 | Merged | Smart Home customization modal supports initial focus, trapped Tab/Shift+Tab, Escape close and focus return. Exact-head CI `49116693106` and main CI `49117050724` passed; Staging and Production on `dd954666` are SUCCESS/Online. | Continue the full Package F acceptance matrix |
| PR #417 | Merged and deployed | Owner cancelled support chatbot. Removed user/admin bot UI and unused component; preserved direct support, tickets, help resources, public website FAQ, booking chat and historical data. Exact-head CI `49168259945`, WebKit `49168259910`, main CI `49168684669`, Landing WebKit `49168684812` passed. Main `2bd6271` deployed SUCCESS to Staging `81750572` and Production `06cf32d9`; no migration. | None for chatbot removal |
| PR #418 | Merged and deployed | Added Business branch/Startup barber-role E2E coverage and deferred barber desk loading until shop data. Exact-head CI `49172458415` and post-merge main CI `49172921578` passed; local focused E2E 8/8. Staging deployment `a3c68b1f-6092-469d-b324-0e2952466ce2` and Production deployment `37174b93-eb23-40c1-8275-03d6d486083a` SUCCESS/Online on `554bb89`, one replica each, no warnings. Staging `/`, `/api/health`, `/app` and Production `/`, `/api/health`, `/app`, `/ehlaqly.apk` returned 200. One client-side health check timed out before reaching Railway; retry and Railway HTTP log returned 200. No migration. | Obtain authenticated Staging/device acceptance; F remains open |
| PR #419 | Merged | Documentation-only refresh of handoff and project trackers for #418 release; exact-head CI and E2E plus post-merge CI `49174460281` passed. No code, schema, migration, or deployment change. | None |
| PR #420 | Merged | Documentation-only refresh distinguishing the deployed runtime SHA from the current docs SHA; exact-head CI and E2E plus post-merge CI `49175596667` passed. No code, schema, migration, or deployment change. | None |
| PR #421 | Merged | Recorded that Staging login rendered but authenticated acceptance remains unverified; docs-only exact-head CI and post-merge CI `49176715955` passed. | Dedicated synthetic OAuth identity/consent and authenticated Staging acceptance remain owner-dependent |
| PR #422: admin responsive shell | Merged | Fixed the 20px horizontal overflow at 320px by allowing account controls to wrap. Playwright shell/home smoke passed six widths (320/375/768/1024/1440/1920) across RTL/LTR and light/dark. Exact-head CI `49177950315`, Landing WebKit `49177950400`, and local focused E2E, typecheck, lint (0 errors; 154 existing warnings) passed. No migration/deployment. | This is shell/home coverage only. Expand safe fixture responses before claiming every lazy-loaded section passed the full A3.2 matrix. |
| Staging/Production migrations | No migration in #404 | Landing/install/SEO change only; no schema change | Do not run migrations for this release |
| Smart Home D | Released | PR #391 merged; migration `20261213005200_barber_home_timeline.sql` is recorded in both custom ledgers | None for D |
| Smart Home E | Released | PR #410 adds tested rules-based report prompts using existing scoped report data; exact-head/main CI and WebKit passed. Main `b2968425` deployed SUCCESS to Staging (`d809f5a5`) and Production (`0ad3c931`). No migration or new RPC. | Continue with Package F; full role/device acceptance remains open |
| Migration ledger comparison | Verified | Both databases contain all 223 migration filenames currently in `supabase/migrations` through `20261213005200_barber_home_timeline.sql`. Staging has 224 rows because it preserves historical extra `20261212000357_booking_reminders_chat_arrival.sql`; Production has 223. | Preserve the Staging-only historical ledger row; do not replay or delete it |

## Completion work still open

| Priority | Work item | Status | Evidence / boundary | Next action |
|---|---|---|---|---|
| P0 | GitHub issue #356: deleted-account isolation and social identity re-registration | Blocked / open | Synthetic email-account lifecycle, deletion scheduling and stale-token checks passed; no Google/Facebook/Apple provider OAuth re-registration proved. Do not alter real users or accept provider terms. | Review current acceptance criteria and remaining code/tests; for real provider case, use an owner-controlled Staging test identity with the owner completing sign-in/consent as needed |
| P1 | Smart Home E: growth insights | Complete | Existing QR/referrals, shop sharing, marketing entry points and period reports are retained; #410 adds period-scoped rule-based prompts from observed data. CI, WebKit and both Railway deployments succeeded. No new RPC/migration. | Proceed to Smart Home F; test all plan/role combinations and responsive/theme/accessibility behavior |
| P1 | Smart Home F: quality and launch acceptance | In progress | PR #418 merged as `554bb89`. Exact-head CI `49172458415` and main CI `49172921578` passed. Role/branch synthetic E2E coverage and deferred desk loading are in both environments; Railway Staging and Production are SUCCESS/Online, one replica, no warnings. Public smoke succeeded; one transient client connection timeout was not seen in Railway logs and succeeded on retry. Bundle measurement shows `/barber` falls from 1,124,201 raw / 334,652 gzip across 17 scripts to 943,085 / 282,665 across 15 (about 16% less gzip). No migration. | Obtain authenticated Staging/device acceptance; do not mark F complete yet |
| P1 | Admin Dashboard 3.0 | Partial / gated | See `docs/ADMIN_3_MASTER_PLAN.md` and `docs/MASTER_REQUIREMENTS.md`; MFA and some money rules require owner control | Re-audit current main and identify owner-dependent versus code work |
| P1 | Refactor/security leftovers | Partial / recheck | Live proxy/IP behavior, Auth rate-limit dashboard, CSP nonce decision, desk boot/batch-save measurement, final desk/provider/booking validation | Inspect `docs/refactor.md` and current settings; preserve deferred nonce decision unless requirements warrant change |
| P1 | Native and real-device/accessibility QA | Not verified | Responsive browser/WebKit CI is not native Android/iOS QA; Google Play is not active | Use authorized devices and record outcomes before claiming release certification |
| P2 | GitHub issue #368 / Subscription V2 | Deferred | Feature gate OFF; current four plans, pricing and entitlements preserved | Keep blocked until catalog/lifecycle work and explicit commercial approval are complete |
| P2 | Owner-managed identity settings | Blocked | R9.5 Google branding/auth domain and R26.3 admin MFA require access/configuration by owner | Document exact owner steps; never request passwords or MFA codes in chat |
| P2 | Historical tracker reconciliation | In progress | Older counts and phase rows in `docs/PROGRESS_TRACKER.md` predate current releases | Reconcile each phase against `MASTER_REQUIREMENTS.md`; preserve historical evidence and correct counts only from source records |

## Operating rules

- Follow `AGENTS.md` and the current owner handoff. Read source requirements before implementation.
- One phase and one PR at a time. Branch from latest `origin/main`; never push directly to `main`.
- Merge only after required exact-head CI and browser checks pass. Do not bypass branch protection.
- For database work, use the approved Staging-first migration process, verify backups and apply only merged migrations. #404 has no database migration.
- Keep Subscription V2 OFF. Do not change prices, plans, entitlements, payments, customer records, historical bookings, or real identities without explicit authorization.
- Use synthetic data in Staging and clean it up. Never write secrets or personal customer data into this tracker.
- Update this file and `AI_CONTINUE_PROMPT.md` after every meaningful milestone, and update `HANDOFF.md` plus the owning phase tracker.

## Next action for a continuing AI

Fetch the latest `origin/main`, inspect `AGENTS.md`, `AI_CONTINUE_PROMPT.md`, `HANDOFF.md`, `docs/MASTER_REQUIREMENTS.md`, `docs/REMAINING_EXECUTION_PLAN.md`, `docs/BARBER_SMART_HOME_PLAN.md`, `docs/ADMIN_3_MASTER_PLAN.md`, `docs/refactor.md`, and current GitHub issues/PRs. Reconfirm the release SHA and Railway deployment state. Then take one concrete P0/P1 requirement, map its acceptance criteria to current code and tests, and implement it on a fresh branch. Do not close #356 or claim project-wide launch readiness based only on the landing release.

## Owner scope update — 2026-12-13
H101 / R24.1–R24.2: support chatbot cancellation released in PR #417 on `2bd6271`; exact-head CI `49168259945`, WebKit `49168259910`, main CI `49168684669` and Landing WebKit `49168684812` passed. Railway Staging `81750572` and Production `06cf32d9` are SUCCESS/Online. The original static failure was a Cairo-midnight-boundary fixture in an existing dashboard test; Cairo-noon fixture fix passed. Retain WhatsApp, email, support tickets, guides/videos, landing FAQ and barber–customer booking chat. Preserve historical FAQ data and existing migration/API contracts; do not recreate the bot. Existing cached app versions may need refresh. #416 docs-only PR merged after CI.

## Admin OS 4.0 — 2026-12-14

Owner approved EHLAQLY ADMIN OS 4.0 on 2026-12-14; see `docs/ADMIN_DASHBOARD.md`. First candidate A4-01/A4-02: preserve #books and books permission, label السيستم, Cairo date presets, guard expense input and concurrent clicks; isolated E2E added. No new financial ledger or schema, no live financial writes; CI and release pending. Server-side idempotency, manual revenue, treasuries, accounting reconciliation and advanced metrics remain subsequent phases.
