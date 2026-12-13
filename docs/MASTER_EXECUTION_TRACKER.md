# Ehlaqly Master Execution Tracker

Last verified: 2026-12-13 15:49 Africa/Cairo (13:49 UTC)
Canonical repository: `7amedgaming-dot/ehlaqly`
Current `main`: `dd9546668b2d749b61633a391b252a29d5760081` (PR #414); exact-head CI `49116693106` and main CI `49117050724` passed (audit, TypeScript, lint, Vitest, build and E2E).
Staging deployment `13cecd57-ce0b-4d52-b48c-7741c050658d` and Production deployment `28d6dd7d-ee1e-4bfd-a6e6-a93aedf7b68f` are SUCCESS/Online on the current main SHA, with no pending work or service warnings. No migration. Authenticated visual walkthrough remains unperformed.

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
| Staging/Production migrations | No migration in #404 | Landing/install/SEO change only; no schema change | Do not run migrations for this release |
| Smart Home D | Released | PR #391 merged; migration `20261213005200_barber_home_timeline.sql` is recorded in both custom ledgers | None for D |
| Smart Home E | Released | PR #410 adds tested rules-based report prompts using existing scoped report data; exact-head/main CI and WebKit passed. Main `b2968425` deployed SUCCESS to Staging (`d809f5a5`) and Production (`0ad3c931`). No migration or new RPC. | Continue with Package F; full role/device acceptance remains open |
| Migration ledger comparison | Verified | Both databases contain all 223 migration filenames currently in `supabase/migrations` through `20261213005200_barber_home_timeline.sql`. Staging has 224 rows because it preserves historical extra `20261212000357_booking_reminders_chat_arrival.sql`; Production has 223. | Preserve the Staging-only historical ledger row; do not replay or delete it |

## Completion work still open

| Priority | Work item | Status | Evidence / boundary | Next action |
|---|---|---|---|---|
| P0 | GitHub issue #356: deleted-account isolation and social identity re-registration | Blocked / open | Synthetic email-account lifecycle, deletion scheduling and stale-token checks passed; no Google/Facebook/Apple provider OAuth re-registration proved. Do not alter real users or accept provider terms. | Review current acceptance criteria and remaining code/tests; for real provider case, use an owner-controlled Staging test identity with the owner completing sign-in/consent as needed |
| P1 | Smart Home E: growth insights | Complete | Existing QR/referrals, shop sharing, marketing entry points and period reports are retained; #410 adds period-scoped rule-based prompts from observed data. CI, WebKit and both Railway deployments succeeded. No new RPC/migration. | Proceed to Smart Home F; test all plan/role combinations and responsive/theme/accessibility behavior |
| P1 | Smart Home F: quality and launch acceptance | In progress | PRs #412 and #414 merged. Exact-head/main CI passed; synthetic E2E covers preference/viewport matrix and keyboard dialog focus behavior. Staging/Production are SUCCESS/Online on `dd954666`; no migration. Existing DB tests cover barber chair scoping and owner-only home expenses/profit. | Complete plan/role matrix, branch switching and measured request/bundle performance; arrange authenticated visual review if available |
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
H101 / R24.1–R24.2: support chatbot cancelled; removal from user and admin UI is in PR #417 on `fix/remove-support-chatbot-20261213`. Initial CI #49167287135 passed WebKit/E2E but failed static on the Cairo-midnight-boundary fixture in an existing dashboard test; fixture now uses Cairo noon and local `npm test` passes 834/834. Exact-head CI rerun and rollout pending. Retain WhatsApp, email, support tickets, guides/videos, landing FAQ and barber–customer booking chat. Preserve historical FAQ data and existing migration/API contracts; do not recreate the bot. Existing cached app versions require refresh or approved server-side configuration retirement. #416 docs-only PR merged after CI.
