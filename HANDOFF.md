Last verified 2026-12-14 00:14 Africa/Cairo. Canonical repository: `7amedgaming-dot/ehlaqly`. `main` is `2bd6271d1511463ad7bf97619581fce9708697e4` after PR #417. Exact-head PR CI `49168259945` and WebKit `49168259910` passed; main CI `49168684669` and Landing WebKit `49168684812` passed. Railway Staging deployment `81750572-db5c-47c3-8219-128eb380ee56` and Production deployment `06cf32d9-9ec5-467c-9622-255def8aef10` are SUCCESS/Online on the merged SHA, one replica each, no warnings. Staging `/`, `/api/health`, `/app`; Production `/`, `/api/health`, `/app`, `/ehlaqly.apk` returned HTTP 200. No migration. PR #417 removes the cancelled support chatbot and keeps other support channels and booking chat. #356 is still a P0 blocker pending real provider OAuth acceptance; #368 stays deferred and Subscription V2 OFF. Full launch readiness is not certified.

## The goal

Complete the approved Ehlaqly 2.0 requirements and Smart Home A–F while preserving approved plans, pricing, entitlements, historical records and customer bookings. Use one phase/PR at a time; never push directly to `main`.

## Where things stand

- Smart Home A–E are merged and deployed. F remains in progress. PR #412 covers RTL/LTR, themes, motion and phone/desktop widths; PR #414 covers keyboard focus in the customization dialog. PR #418 (`test/smart-home-f-plan-role-matrix`) defers loading the barber desk until shop data exists and adds Business branch/Startup barber role E2E coverage. Exact-head E2E passed; the first static run failed the Arabic JSX coverage because the loader had a raw Arabic `label` string. Replaced it with the shared localized `<Loading />`; the focused localization test, TypeScript and lint pass locally. CI rerun is pending. `node scripts/measure-js.cjs --json` on same-machine builds measured signed-out `/barber` JS falling from 17 scripts / 1,124,201 raw / 334,652 gzip bytes to 15 / 943,085 / 282,665 (16% lower gzip).
- Support chatbot cancellation is released in PR #417. Commit `2bd6271`; no migration or historical data deletion. CI/WebKit and both Railway deployments passed. Cairo-noon fixture fix resolves the initial static CI failure. WhatsApp/email, tickets, help resources, public FAQ and booking chat remain.
- Staging and Production are healthy on `2bd6271`. Public route smoke passed, including APK HEAD response. No authenticated visual walkthrough was performed.
- Issue #356 remains a P0 blocker: code and synthetic lifecycle checks exist, but genuine Google/Facebook/Apple identity retirement and same-provider re-registration were not completed. Do not mutate real identities or claim launch approval.
- Issue #368 is deferred. Keep Subscription V2 OFF and commercial terms unchanged.
- Remaining work: Smart Home F performance evidence and authenticated/device acceptance; #356 provider acceptance; owner-managed Auth rate-limit review, R9.5 branding/auth domain and R26.3 MFA; admin 3.0 gated requirements; release backup/restore/rollback and native-device checks. See `AI_CONTINUE_PROMPT.md` and `docs/MASTER_EXECUTION_TRACKER.md`.

## Waiting on another phase

| Requirement / item | Waits for |
| --- | --- |
| Issue #368 | Subscription V2 catalog and checkout readiness plus explicit commercial approval. |
| R9.5 / R26.3 | Owner access to Google/Supabase identity settings and admin MFA enrollment. |
| R27.8 / R30.1 / R31.2 | Staging acceptance, backup/restore and rollback readiness, and owner release approval. |
| Auth rate limits | Dashboard access for Supabase project `gpqklmywdycqwcrxexgv`; nonce CSP stays intentionally deferred. |
| Admin Dashboard 3.0 A3.1–A3.11 | Refactor/security gate, A3.1 evidence, A3.3 before A3.4, and owner money rules for A3.6/A3.7. |

## Files involved

- Smart Home: `docs/BARBER_SMART_HOME_PLAN.md`, `src/components/barber/Dashboard.tsx`, `src/components/barber/report-insights.ts`, `src/lib/db.billing.test.ts`, `e2e/smart-home.spec.ts`.
- Release/auth: `docs/MASTER_EXECUTION_TRACKER.md`, `docs/MASTER_REQUIREMENTS.md`, `docs/REMAINING_EXECUTION_PLAN.md`, `docs/refactor.md`, issue #356, `docs/ROLLBACK_PLAN.md`.
- Continuation: `AI_CONTINUE_PROMPT.md`, this file, `docs/PROGRESS_TRACKER.md`.

## What changed (this round)

- PR #417 merged to `main` as `2bd6271`; exact-head CI and WebKit passed. Main CI and Landing WebKit passed. No migration.
- Deployed commit `2bd6271` to Staging and Production. Railway reports both SUCCESS/Online. Public smoke: Staging `/`, `/api/health`, `/app` 200; Production `/`, `/api/health`, `/app`, `/ehlaqly.apk` 200.
- Created `test/smart-home-f-plan-role-matrix` from the current main. Lazy-load the desk until shop data exists; an isolated E2E switches Business main→branch→Startup barber, checks selected-shop RPCs and verifies POS/queue stay hidden for the barber. Focused local E2E and production build passed. No database changes.
- Desktop clone `C:\Users\Mohamed\Desktop\احلقلي\Ehlaqly-Complete-2026-12-12` was fast-forwarded to `2bd6271` and is clean.

## What failed and why

- The first version of the new synthetic branch test used a non-existent plan key (`business`) and omitted nullable `shop_home_numbers` fixture data, which caused a test-only render error. Corrected it to the real `chain` plan key and explicit `null` fixture responses; the focused test now passes. No production defect was found. Production build measurement shows 16% lower gzip JS for signed-out `/barber` after the dynamic import.
- PR #418 first static CI run found the new loading fallback contained untranslated Arabic JSX text. Switched to the shared translated Loading component; `i18n-coverage.test.ts` passes locally, and CI rerun is pending.
- First Production smoke call to `/app` had a transient connection failure; a repeat HEAD smoke returned HTTP 200. Do not report the transient failure as a current outage.
- Manual authenticated visual review and native Android/iOS verification were not performed. #356's genuine provider acceptance remains open; do not close it on synthetic email tests.

## Next step

1. Complete current Smart Home F branch: review the role/plan/branch test and exact-head CI. The local production bundle delta is measured; capture a safe authenticated Staging request walkthrough if a synthetic account is available, or leave the limitation explicit.
2. Run required CI on exact PR head, merge only when green, deploy Staging then Production, and verify health/routes. No migration is expected for F tests.
3. Revisit issue #356 only with a synthetic owner-controlled provider identity; owner must complete provider login/consent. Never ask for a password or one-time code in chat.
4. Keep full launch readiness uncertified while #356, Admin 3.0, security settings, backup/restore, and native-device acceptance remain unresolved. Keep Subscription V2 OFF and #368 deferred.
