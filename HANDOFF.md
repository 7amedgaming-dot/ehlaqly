# HANDOFF

Where the work stands right now. Read it first, update it last ([AGENTS.md §0](AGENTS.md#0-handoffmd-read-it-first-update-it-last)). Keep it short: **replace** what is out of date, don't prepend dated entries. The history up to 2026-12-21 is in [docs/archive/HANDOFF_HISTORY_2026-12.md](docs/archive/HANDOFF_HISTORY_2026-12.md); after that, history lives in the PRs and in the log of [docs/LAUNCH.md](docs/LAUNCH.md).

Last updated: 2026-12-22 · main `ef4caf9`.

## The goal

Launch Ehlaqly. Launch work follows [docs/LAUNCH.md](docs/LAUNCH.md) (25 / 95 items documented when this was written); requirements stay in [docs/MASTER_REQUIREMENTS.md](docs/MASTER_REQUIREMENTS.md). One phase or part per PR; never push to `main`.

## Where things stand

- Live on Railway: #652 (optional Liquid Glass) and #654 (default light glass, shop cards, simpler barber home).
- [L07-03](docs/LAUNCH.md#phase-07) Google Play campaign: part 1 (#666, Google Play button on the landing, `/app` and every install card; the landing QR opens Google Play; `PLAY_URL` in `src/lib/support.ts`) and part 2 (#668, `PlayBanner` on «حسابي» and the barber desk home, hidden inside the apps and on iPhone/iPad, «اقفل» saved as `ehlaqly:play-banner-off`) are merged; the Railway deploy waits for the owner's OK. Part 3 (#669) is merged too: migration `20261221221311_platform_notice_link_and_cron.sql` adds the `ehlaqly-notices` minute cron (`platform_notices_tick`, scheduled admin notices never left before) and an internal link on notices; `/play` redirects to the Play listing. The owner approved the notice text 2026-12-21 («احلقلي دلوقتي على Google Play», link `/play`, everyone: 670 at the time). Order: staging then production migration, Railway deploy that serves `/play`, then schedule the notice.
- Launch tracker: phase 01 4/4, 03 security 12/31, 04 quality 9/17, 07 0/3; phases 05–08 and 10 not started. See the table at the top of [docs/LAUNCH.md](docs/LAUNCH.md).
- Open draft PRs (check `gh pr list` before choosing work, this list drifts):
  - #656 central appearance control (AC-01) · #657 Liquid Glass polish · #658 intro logo animation scoped to the intro.
  - #659 one `my_bookings` request per screen (B-08) · #651 the earlier B-08 attempt.
  - #660 full Content-Security-Policy in **Report-Only** (L03-17) · #661 GitHub Actions pinned to SHAs + Dependabot (L03-27).
  - #663 terms and privacy wording matches the app (L03-29, owner approved the wording) · #664 Sentry scrubber hides share links, reset tokens and RPC personal fields (L03-30).
  - #665 uptime check also reaches the database; Google Places docs match the code (the key is the only switch) · #670 shop page loads the map only near the screen (Lighthouse mobile 57 → to re-measure after deploy).
  - #655 commercial V2 release acceptance tests · #650, #646 (not draft).
- L03-31 done 2026-12-21: no Google data stored beyond `google_place_id`; the live search lists 99 shops and none is a test shop.
- L03-22 (sign-in replies, password length) checked 2026-12-21: same reply for unknown account and wrong password; 8+ characters on every server path. Gap: the Supabase minimum password length is still the default, so `ChangePassword.tsx` and `/auth/reset` (which call Supabase directly) accept 6.
- Subscription V2 gate stays OFF; #368 deferred.

## Waiting on another phase

| Requirement / item | Waits for |
| --- | --- |
| Issue #368 | Subscription V2 catalog and checkout readiness plus explicit commercial approval. |
| R9.5 / R26.3 | Owner access to Google/Supabase identity settings and admin MFA enrollment. |
| R27.8 / R30.1 / R31.2 | Staging acceptance, backup/restore and rollback readiness, and owner release approval. |
| Supabase dashboard: Auth rate limits, leaked-password protection, minimum password length 8, Advisors | The owner signing in to the Supabase dashboard (deferred 2026-12-21). |
| Sentry: «Prevent Storing of IP Addresses» (L03-30) | The owner turning it on in the Sentry project's Security & Privacy settings. |
| Enforcing CSP | #660 deployed, about a week of `csp report-only:` lines in the Railway logs reviewed. Nonce CSP stays deferred. |
| Admin Dashboard 3.0 A3.6 / A3.7 | Owner money rules. |
| Barber Smart Home F | Signed-in and device acceptance ([plan](docs/archive/BARBER_SMART_HOME_PLAN.md)). |

## Files involved

- Trackers: [docs/LAUNCH.md](docs/LAUNCH.md), [docs/MASTER_REQUIREMENTS.md](docs/MASTER_REQUIREMENTS.md), [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) (owner decisions, conflicts), this file.
- Records: [docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md), [BUG_REPORT.md](BUG_REPORT.md), [TESTING_REPORT.md](TESTING_REPORT.md).
- Map of every doc: [docs/README.md](docs/README.md).

## What changed (this round)

- Docs cleanup: 31 finished plans, reports and old prompts moved to [docs/archive/](docs/archive/); this file cut from 104 KB to the current state; agents now update one launch tracker, not five.
- **2026-12-22, PR #667 merged (`920c2fc1`) and live (R22.13–R22.15):** barber login without «دخول سريع»; settings «نوع الحساب» (`set_my_account_type`, migration `20261221223651`, applied on staging then production; authenticated yes, anon no); settings «طريقة العرض» computer/phone, phone view framed at `/phone` (headers now `frame-ancestors 'self'` + `X-Frame-Options: SAMEORIGIN`, owner approved). Railway active deployment is #667; live check: `/api/health` ok, `/phone` 200, barber login has no «دخول سريع» after a reload (installed apps may show the old build until the service worker updates). Not checked: switching account type on a real account.
- **2026-12-22, central appearance AC-01 (#656) merged, flag not activated:** the admin can set one theme/style for everyone through `admin_set_flag` / `app_flags`; no schema change. AC-02 to AC-07 are not implemented; no live restrictions.

## What failed and why

- Nothing open. (Earlier failures are in the history file.)

## Next step

1. Merge the open PRs once CI is green on their exact head (#646, #657, #658, #661, #663, #672), then apply the #672 migration (staging, then production) and deploy.
2. After #660 is deployed, read `csp report-only:` in the Railway logs for a week, then propose enforcing it.
3. Launch phase 05: signed-in user journeys on Staging (customer, barber, admin), including signing up again with the same Google account after deleting one (#356 was closed by #570; this checks it end to end).
4. The owner: the Supabase dashboard items in the table above.
