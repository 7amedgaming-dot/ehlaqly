Last verified 2026-12-14 01:23 Africa/Cairo. Canonical repository: `7amedgaming-dot/ehlaqly`. `main` is `90c4062c79a3b19068ebd1d38c50487025f0f987` after PR #422; exact-head CI `49177950315` and Landing WebKit `49177950400` passed. Post-merge CI `49178320459` and Landing WebKit `49178320510` are running. Runtime code SHA remains `554bb8988e81c2011b847432f6230429c630d0ed` from PR #418; exact-head CI `49172458415` and main CI `49172921578` passed. Railway Staging deployment `a3c68b1f-6092-469d-b324-0e2952466ce2` and Production deployment `37174b93-eb23-40c1-8275-03d6d486083a` are SUCCESS/Online on runtime SHA `554bb89`, one replica each, no warnings or pending work. Staging `/`, `/api/health`, `/app` and Production `/`, `/api/health`, `/app`, `/ehlaqly.apk` returned HTTP 200. One client-side health request timed out before reaching Railway; retry and Railway HTTP logs returned 200. PRs #419–#422 merged; #419–#421 were docs-only, and #422 changes CSS/E2E only with no migration or deployment. Desktop clone is synchronized clean to `90c4062`. Public Staging login rendered, but no authenticated walkthrough or native-device review was performed. PR #418 extends Smart Home F role/branch coverage and defers barber desk JS, reducing signed-out `/barber` gzip JS by about 16%. PR #422 fixed the 20px admin header overflow at 320px; its responsive smoke covers shell/home at six widths × RTL/LTR × light/dark, not every lazy-loaded section in A3.2. #356 remains a P0 blocker pending genuine provider OAuth acceptance; #368 stays deferred and Subscription V2 OFF. Full launch readiness is not certified.

## The goal

Complete the approved Ehlaqly 2.0 requirements and Smart Home A–F while preserving approved plans, pricing, entitlements, historical records and customer bookings. Use one phase/PR at a time; never push directly to `main`.

## Where things stand

- Smart Home A–E are merged and deployed. F remains in progress. PR #412 covers RTL/LTR, themes, motion and phone/desktop widths; PR #414 covers keyboard focus in the customization dialog. PR #418 is merged as `554bb89`: it defers loading the barber desk until shop data exists and adds Business branch/Startup barber role E2E coverage. Exact-head CI `49172458415` (including static/E2E/check), main CI `49172921578`, focused local E2E 8/8, TypeScript, lint, i18n coverage and optimized build passed. The initial static CI localization failure was fixed with the shared `<Loading />`. Same-machine production measurements show signed-out `/barber` JS falling from 17 scripts / 1,124,201 raw / 334,652 gzip bytes to 15 / 943,085 / 282,665 (about 16% lower gzip). Staging and Production are deployed and healthy on `554bb89`; public route smoke returned 200, with one transient client-side health connection timeout that recovered on retry and did not reach the Railway service.
- Support chatbot cancellation is released in PR #417. Commit `2bd6271`; no migration or historical data deletion. CI/WebKit and both Railway deployments passed. Cairo-noon fixture fix resolves the initial static CI failure. WhatsApp/email, tickets, help resources, public FAQ and booking chat remain.
- Staging and Production are healthy on `554bb89`; `/`, `/api/health`, `/app`, and Production `/ehlaqly.apk` returned 200. A transient client-side health connection timeout did not reach Railway and recovered on retry; Railway service has no warning/critical issues. No authenticated visual walkthrough was performed.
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
- PR #418 first static CI run found the new loading fallback contained untranslated Arabic JSX text. Switched to the shared translated Loading component; `i18n-coverage.test.ts` passed locally, exact-head CI `49172458415` and main CI `49172921578` passed.
- First Production smoke call to `/app` had a transient connection failure; a repeat HEAD smoke returned HTTP 200. Do not report the transient failure as a current outage.
- Manual authenticated visual review and native Android/iOS verification were not performed. #356's genuine provider acceptance remains open; do not close it on synthetic email tests.

## Next step

1. Complete current Smart Home F branch: review the role/plan/branch test and exact-head CI. The local production bundle delta is measured; capture a safe authenticated Staging request walkthrough if a synthetic account is available, or leave the limitation explicit.
2. Run required CI on exact PR head, merge only when green, deploy Staging then Production, and verify health/routes. No migration is expected for F tests.
3. Revisit issue #356 only with a synthetic owner-controlled provider identity; owner must complete provider login/consent. Never ask for a password or one-time code in chat.
4. Keep full launch readiness uncertified while #356, Admin 3.0, security settings, backup/restore, and native-device acceptance remain unresolved. Keep Subscription V2 OFF and #368 deferred.
