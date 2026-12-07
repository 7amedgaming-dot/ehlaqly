# HANDOFF

Last updated 2026-12-07. This work starts the 75-decision Ehlaqly 2.0 update from `8752303` (the main and live Railway baseline). See [the execution plan](plan.md) and [decision-level status](docs/IMPLEMENTATION_STATUS.md).

## The goal

Deliver all 75 decisions in the approved Ehlaqly 2.0 plan on top of existing features, with one part and one PR at a time. Keep the four plans, their prices and limits, and all historical data.

## Where things stand

- 37 decisions implemented with test evidence, 31 partially implemented, 4 unimplemented, 3 need verification. Decision 46 is implemented and tested on this review branch.
- Existing production deployment `bea4d2e4-9a70-4d61-b93f-755b14c39198` serves `8752303`; public checks succeeded and the removed home service redirects to bookings.
- The original release blockers remain tracked in the previous plan. Railway approval, the database ledger, staging and restore readiness are tracked in [the deployment checklist](docs/DEPLOYMENT_CHECKLIST.md).
- GitHub showed one remote branch and no open PR before this part. Prior unmerged backup branches named in the previous handoff were not available in this checkout.

## Waiting on another phase

| Requirement | Waits for |
| --- | --- |
| Queue, decisions 4, 7–9, 69 | Phase 02 / Phase 07 entitlement reconciliation, preserving existing appointments and records. The old catalog enables Business and System; approved 2.0 enables only Pro. |
| R9.5 | Owner-managed Google and Supabase settings. |
| R26.3 | Owner enrollment and activation of admin MFA. |
| R27.8, R30.1, R31.2 | Staging, approved backup and tested restore, rollback readiness and release approval. R30.1 was deferred by the owner in the previous plan. |

## Files involved

- `docs/EHLAQLY_V2_MASTER_PLAN.md`, `docs/IMPLEMENTATION_STATUS.md`, `plan.md`, QA, security and deployment documentation.
- `src/app/globals.css` and `src/app/layout.tsx` apply the shared Montserrat Arabic Bold font.
- `e2e/typography.spec.ts` checks the actual Montserrat Arabic Bold font used to render text on a mobile viewport in RTL and LTR.

## What changed (this round)

- Mapped the 75 decisions to source, earlier requirements/PRs and acceptance checks. Implemented the owner's revised decision 46 with self-hosted, OFL-licensed Montserrat Arabic Bold (700) for both interface languages.
- Baseline 547 Vitest tests and TypeScript passed. Candidate production build, 11 Chromium tests, TypeScript, migration-order check and dependency audit passed locally. This part has no database migration.

## What failed and why

- Production database migration ledger and the live integrations were not independently verified in this pass. GitHub reports main unprotected and declined to list branch rules for this private repository.
- The latest repository copy contains old queue entitlement assumptions. Switching off the feature without addressing booking and lifecycle paths could strand existing work.

## Next step

1. Finish review of the phase 01 PR through the documented CI and release process.
2. Start a fresh branch for the Pro-only queue after phase 01. Map customer and desk immediate bookings, scheduled acceptance/check-in, auto-settlement, staff permissions, historical ticket handling, navigation, and branch scope. Add isolated regressions for all four plans.
3. Continue the ordered work packages in `plan.md`. Before sensitive production changes or formal release, resolve the deployment checklist.
