# HANDOFF

Where the work stands, for the next person or AI session. **Read it first; update it at least once every hour of work and at the end of every session** (rules in [AGENTS.md §0](AGENTS.md)).

Last updated 2026-12-05. `main` is at `a95c8f0` (#214). Live DB: every migration through `20261212000267_shop_moderation_controls.sql` applied, none pending (`db-migrate.cjs --check`, 2026-12-05).

## The goal

Finish the owner's master plan (15 phases, 220 requirements in [`docs/MASTER_REQUIREMENTS.md`](docs/MASTER_REQUIREMENTS.md)) to production standard, so احلقلي can launch and be sold to barber shops:
- every requirement built in the database first (SQL functions + RLS), then the UI;
- tested (DB tests in `src/lib/db.billing.test.ts`, browser checks in `e2e/`), with CI green;
- one PR at a time from `main`, migrations applied to the live DB right after each merge;
- staging, backups and the rollback plan come last, after everything else.

## Where things stand

- Register (rows `R…` in the master register, counted 2026-12-05): **207 done, 12 to do, 1 blocked** (R26.3, waits for the owner). Some plan files still say 206; the register rows are the truth.
- No open PRs. #214 (R25.3 part 1) merged at `a95c8f0`, migration 267 applied.

| Phase | State | Left |
|---|---|---|
| 01 – 04, 06, 07, 09 – 14 | ✅ done | — |
| 05 Auth and onboarding | 16 / 17 | R9.5: the owner's Google Cloud / Supabase settings |
| 08 Shop system and roles | 13 / 16 | R13.5 (options, bundles, price per worker), R26.1 (custom shop role), R26.3 (owner turns 2FA on) |
| 15 Admin, security, release | 15 / 24 | R25.3 part 2 (a custom plan / limits for one shop), R25.6, R27.4, R29.1, R31.1; last: R28.2, R27.8, R30.1, R31.2 |

Owner items NEW-01 – NEW-08 are tracked in the register; NEW-09 (Paymob) is deferred by the owner.

## Waiting on another phase

Skipped on purpose; finish each one as soon as the thing it waits for is done (rule in [AGENTS.md §0](AGENTS.md)).

| Requirement | Phase | Waits for | Why |
|---|---|---|---|
| R9.5 Google sign-in name and logo, own auth domain | 05 | the owner | settings in Google Cloud and Supabase, not code |
| R26.3 admin 2FA required | 15 | the owner | built; the owner enrolls an authenticator and turns it on |
| R30.1 backups and tested restore | 15 | the owner | Supabase is on Free (no scheduled backups); needs a paid plan or an approved backup method |

## Files involved

- Plan: `docs/MASTER_REQUIREMENTS.md` (source of truth), `docs/REMAINING_EXECUTION_PLAN.md`, `docs/PROGRESS_TRACKER.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/SECURITY_AUDIT.md`.
- Rules for agents: `AGENTS.md`, `CLAUDE.md`.
- Database: `supabase/migrations/` (latest applied: `20261212000266_scheduled_platform_notices.sql`); find a function's live version with `node scripts/db-map.cjs NAME`.
- Phase 15 admin: `src/app/admin`, `src/components/AdminDashboard.tsx`, `AdminFlags.tsx`, `MaintenanceBanner.tsx`.
- Shop roles (R26.1): `20261212000140_shop_roles_audit_log.sql`, `src/lib/shop-roles.ts`.

## What changed (this round)

- #199 – #213 (2026-12-04): PWA live pages out of offline storage (R29.2), support tickets (R25.8), admin reports and exports (R25.2), identity-code hardening and private recovery (R27.4 part), invoice copies without coupons (NEW-08), admin booking/customer lookup and lazy tabs (R25.1, R29.1 part), desk booking retries (R27.7), referral review (R21.10), custom platform roles (R26.2), coupon campaigns (R21.9), read-only support sessions (R25.5), CI browser workflows and booking draft (NEW-03, R31.1 part), invoice source labels (NEW-08 C), scheduled bilingual notices (R25.7, migration 266).
- #214 (R25.3 part 1): `shops.admin_hidden` and `shops.admin_suspended` are separate from approval and the plan; `admin_shop_set_control` (suspend / restore need a 3 – 180 character reason) logs to `shop_moderation_actions` + `platform_audit_log`; `admin_shop_edit_identity` edits name / area; hidden or suspended shops drop out of `shops_read`, `nearby_shops`, `shop_public`, `shop_slots`, `shop_queue_state`, and the owner sees the reason `held`. Reviewed before merge: every redefined function started from its live version. Not changed: `shop_estimate` still answers for a hidden shop (only a wait estimate, no booking possible).
- 2026-12-05: this file rewritten (it still pointed at R25.4 / migration 257); AGENTS.md §0 now asks for an update every hour of work.

## What failed and why

- **Stacked phase PRs conflicted** (phases 02 / 03 on top of 01 while phase 12 went to `main`; two migrations collided). **Rule:** one PR at a time, from `main`, merged before the next starts.
- **Two sessions did the same work** on 2026-12-03 (R10.6 / R10.10, #171 closed). **Rule:** check open PRs and remote branches before starting a part.
- **HANDOFF went stale**: it was only updated at the end of sessions, and sessions stopped without it. **Rule now:** update it every hour of work (AGENTS.md §0).
- Signed-in screens are mostly covered by tests, not a browser: R11.8 auto close, chair states, plan invoice page, admin refund form, branch screens, bar pins, self-delete, ready lists, sign-up steps. Open `/barber` as a seed owner (`0159999xxxx`, password in `.env.local`) to look.

## Next step

1. R25.3 part 2: an admin sets a custom plan / staff and chair limits for one shop (today only the plan-wide `admin_set_plan_limits` exists), audited like part 1. Then R25.3 is done.
2. Check the #214 admin buttons in a browser as an admin (hide / show, suspend / restore with a reason, edit name / area) on a seed shop, and put it back.
3. R26.1 custom shop role (own permission list on top of `shop_role_perms` / `require_shop_perm`).
4. R13.5 rest: service options, bundles, price per worker.
5. R25.6 rest: areas, banners, policy versions with re-consent.
6. R27.4 and `docs/SECURITY_AUDIT.md` remaining items 1 – 5 (OTP replay tests, no account enumeration on phone sign-up / linking, RLS least-privilege matrix, upload checks, branch protection).
7. R29.1 performance on the other screens; R31.1 per-plan browser and money tests.
8. Last, before launch: R28.2 remove seed / test data, R27.8 staging, R30.1 backups + restore drill, R31.2 release gate with the owner's yes.
