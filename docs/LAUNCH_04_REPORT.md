# Launch 04 | Quality and performance

20 December 2026 · Baseline `97297b2` · [PR #648](https://github.com/7amedgaming-dot/ehlaqly/pull/648)

## Checks and remaining work

| ID | Evidence | Outcome |
|---|---|---|
| L04-01 | TypeScript passed. ESLint returned 0 errors and 172 warnings. Compared the four code files changed since 897c36a with the same ESLint version. No new warning in those files. 961 tests passed across 98 files. | Checked |
| L04-02 | Local production build and all 148 browser tests passed on the baseline. The pricing fix also passed a fresh build, both pricing browser tests, type checking and lint on all three edited files. | Checked |
| L04-03 | Matched all 289 migration filenames against both Staging and Production ledgers. Migration order passed. No new SQL in this PR. | Checked |
| L04-04 | Booking, desk, quota and plans tests passed. A cross-layer comparison of every limit is still needed. | Partial |
| L04-05 | No database function edited. Run db-map before the next routine change. | Standing rule |
| L04-06 | Pricing fixture confirms the public plan list uses database prices and hides internal offers. Audit the remaining UI limits separately. | Partial |
| L04-07 | i18n-coverage.test.ts passed for client text, labels and dictionary entries within its coverage. Server-only pages are outside this test. | Checked |
| L04-08 | Reviewed errorCode branches including LiveShop's local variable against the 83 ErrorCode literals. The booking, slot, break, location and phone codes are present. PostgREST column errors and country codes are separate. errors.test.ts and TypeScript passed. | Checked |
| L04-09 | No TODO, FIXME or HACK markers in src or scripts. Strict unused-local and parameter checks passed. ESLint flagged the unused mock argument _request in service-worker.test.ts. Keep maintenance and shops_signup_closed as operational switches. Review dynamically created flags with the owner before retirement. | Inventory recorded |
| L04-10 | See mobile request counts below. | Measured |
| L04-11 | See mobile scores below. Retest after release. | Below target |
| L04-12 | All 28 application pages share 284.4 KiB of compressed JS. See breakdown below. | Measured |
| L04-13 | Need isolated representative data and query plans for search, boot, dashboard and admin workloads. | Open |
| L04-14 | live.test.ts confirms shared channels, reconnection and cleanup. The home and shell still issue identical booking reads at startup. Measure before merging read consumers. | Partial |
| L04-15 | CI excludes documentation-only changes and caches npm, Next and browser assets. WebKit and iOS have path filters. Scheduled monitoring and backups remain independent. | Checked |
| L04-16 | Railway config reports staging sleep enabled. Image size and peak memory still require platform metrics. | Partial |
| L04-17 | Read-only snapshot below. Egress and peak realtime connections still require period usage reports. | Partial |

## Mobile requests

Pixel 7 emulation (412 × 839), isolated Chromium context per route, local production build, fixture gateway and mocked signed-in roles from workflows.spec.ts and admin-responsive.spec.ts. Count browser requests to the fixture Supabase origin through 5.5 seconds after load. Server-rendering requests, live GPS and real traffic are excluded. Initial incomplete fixture runs were discarded. All five retained pages rendered their expected UI.

| Screen | Requests | Identical path, query and body |
|---|---:|---|
| /explore | 10 | my_bookings ×4 |
| /s/fixture | 22 | my_bookings ×2 |
| /barber | 29 | shop_setup_get ×2 |
| /admin | 15 | whoami ×3 |
| /bookings | 10 | my_bookings ×4 |

The barber desk requested shops four times and profiles twice with different signatures. Keep those reads separate until their projections and filters are compared. Check CustomerShell, ActiveBanner, CustomerHome and Bookings first. Avoid persisting account data between sessions.

## Mobile Lighthouse baseline

Single runs before the fix, target 90 in each category. Public pages used Lighthouse 13.9.1. The shop used Lighthouse 12.8.2 on an isolated local shop fixture while the browser suite was running. It is not a production benchmark. The two local navigation traces that failed were discarded.

| Page | Performance | Accessibility | SEO | Best practices |
|---|---:|---:|---:|---:|
| Home | 55 | 100 | 100 | 77 |
| Pricing (/barbers) | 55 | 96 | 63 | 77 |
| Fixture shop | 53 | 100 | 100 | 96 |

Home LCP was 4.7 s, total blocking time 1510 ms. Pricing LCP was 6.7 s, blocking time 950 ms. Investigate shared startup work and third-party scripts. The /barber exclusion also covered the public /barbers page. PR #648 adds a more specific public rule and a focusable main landmark for the existing skip link.

## JavaScript per page

Production Next build, gzip KiB per file using Node zlib. For each page in app-path-routes-manifest.json, combine build-manifest rootMainFiles and that page's client reference manifest entryJSFiles. Deduplicate paths before summing. Excludes API handlers, internal errors, images and deferred imports. These are build estimates, not network transfer measurements.

All pages exceed 250 KiB because the 13 files common to every page already total 284.4 KiB. They include framework startup and shared layout entries. The right column isolates additional chunks. Prioritize the common entry path, then admin preview and landing.

| Route | Total KiB | Beyond shared KiB |
|---|---:|---:|
| `/account/devices` | 289.1 | 4.7 |
| `/account` | 302.7 | 18.3 |
| `/b/[id]` | 291.6 | 7.1 |
| `/bookings` | 292.9 | 8.5 |
| `/explore` | 306.3 | 21.9 |
| `/r/[id]` | 303.2 | 18.8 |
| `/s/[slug]` | 320.9 | 36.5 |
| `/share/[token]` | 288.6 | 4.1 |
| `/ticket` | 287.6 | 3.2 |
| `/about/developers` | 288.4 | 4 |
| `/about` | 289 | 4.5 |
| `/admin/login` | 287.9 | 3.5 |
| `/admin` | 307.9 | 23.5 |
| `/admin/preview/[view]` | 345.7 | 61.3 |
| `/app` | 285.3 | 0.9 |
| `/area/[area]` | 285.5 | 1.1 |
| `/auth/callback` | 287.8 | 3.4 |
| `/auth/connect` | 290.3 | 5.9 |
| `/auth/reset` | 286.5 | 2.1 |
| `/barber` | 302.2 | 17.7 |
| `/barber/plan-invoice/[id]` | 286.2 | 1.8 |
| `/barbers` | 285.5 | 1.1 |
| `/delete-account` | 287.9 | 3.5 |
| `/login` | 303.2 | 18.8 |
| `/` | 331.2 | 46.8 |
| `/privacy` | 285.5 | 1.1 |
| `/settings` | 298.5 | 14 |
| `/terms` | 285.5 | 1.1 |

## Database and storage snapshot

| Environment | Database MiB | Stored object MiB | Objects | Active jobs / total |
|---|---:|---:|---:|---:|
| Staging | 34.12 | 0.10 | 1 | 2 / 2 |
| Production | 73.51 | 22.07 | 129 | 9 / 9 |

Object sizes use storage metadata. These figures do not estimate plan charges.
