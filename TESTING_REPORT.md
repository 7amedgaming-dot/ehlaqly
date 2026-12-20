# TESTING_REPORT — Ehlaqly

Update this file after every test round. Newest round first. Only write what was actually run; say what was not.

## Round 2026-12-20 · Launch 04

[Results and scope](docs/LAUNCH_04_REPORT.md) · 97297b2 passed 961 local tests and 148 browser scenarios. Both updated pricing tests passed after a fresh build for #648. Mobile tests used local fixtures. No live account changes.

## Round 2026-12-15 (full review session, branch `fix/full-review-2026-12-15`)

Code under test: `origin/main` at `6181f82` (#500). Production URL https://ehlaqly.com.

### Automated checks (local, Windows, Node 22)

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit -p .` | ✅ 0 errors |
| Lint | `npm run lint` | ✅ 0 errors, 157 warnings (see BUG_REPORT B-01) |
| Unit + DB tests (PGlite) | `npx vitest run` | ✅ 94 files, 887 tests passed |
| Dependency audit | `npm audit --audit-level=high` | ✅ 0 vulnerabilities |
| Playwright E2E | not run locally | Runs in CI on every PR (job `e2e`); #497 and #499 heads green |
| Next build | not run locally | Runs inside CI `e2e` job |

### Database state (read-only, `node scripts/db-migrate.cjs --check`)

| Environment | Result |
| --- | --- |
| Production `gpqklmywdycqwcrxexgv` (PG 17.11) | ✅ every migration applied, none pending (last `20261215054641_subscription_v2_addon_quote.sql`) |
| Staging `skqqziqnfvfwjjdbqavc` (PG 17.12) | ✅ every migration applied, none pending |

### Live production smoke (signed out)

| Path | HTTP | Time |
| --- | --- | --- |
| `/`, `/login`, `/barber`, `/admin`, `/explore`, `/barbers`, `/app` | 200 | 0.19–0.35 s |
| `/api/health` | 200 `{"ok":true}` | — |
| `/api/otp/send` (GET, mode check) | 200 | — |
| `/sitemap.xml`, `/robots.txt`, `/manifest.webmanifest`, `/sw.js` | 200 | — |
| `/.well-known/assetlinks.json` | 200, `com.ehlaqly.app` fingerprint present | — |

Security headers on `/login`: CSP (`frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'`), HSTS, `x-frame-options: DENY`, `nosniff`, COOP, Permissions-Policy, Referrer-Policy. ✅

### Browser walkthrough (in-app browser, mobile 375×812)

| Screen | Result |
| --- | --- |
| Landing `/` | ✅ intro animation, then hero and CTAs; no horizontal scroll |
| `/explore` | ✅ location sheet («تفعيل الموقع / اختيار المنطقة يدويًا / مش دلوقتي»); after «مش دلوقتي» 59 shops listed, filters, cards with «احجز دورك» |
| Shop page `/s/s-0e9390f67c` | ✅ photos, rating, code, hours, services and prices, sticky «احجز دورك دلوقتي»; no console errors; 11 RPCs on open, all < 300 ms (BUG_REPORT B-02) |

### Real Chromium checks (Playwright, headless, production)

| Check | Result |
| --- | --- |
| Service worker on `/explore`, desktop + Pixel 7 | ✅ registered, scope `/`, controls page after reload, no errors (B-04) |
| `/explore` heading + location sheet, Pixel 7 | ✅ 1.1 s; 2.1 s with 4G-like network and CPU ×4 (B-03) |
| Shop page after #504 | ✅ 4 RPCs on open (was 11), page renders, no console errors |

### Signed-in walkthrough on Staging (Playwright Chromium, 2026-12-15, app `86f8ec0`)

Seed test accounts only (`scripts/seed-dev.cjs`), on https://ehlaqly-staging-staging.up.railway.app. No console errors and no failed RPC/API calls in any step.

| Journey | Account | Result |
| --- | --- | --- |
| Sign in with phone + password | customer c1 (Pixel 7) | ✅ lands on `/explore`; location sheet shows |
| Updated terms prompt | c1, hamed | ✅ «الشروط اتحدّثت» sheet shows once; accepting it continues |
| Book «قص شعر», «أقرب دور» | c1 | ✅ 3 steps (services, time, confirm), ticket `/r/…` «قيد التأكيد», booking ref 1, 100 EGP |
| Accept the request | owner hamed (desktop) | ✅ «الطلبات» shows it with the 10-minute timer; «اقبل» works; plan counter 4 → 5 of 2,000 |
| Queue: «وصل، ابدأ» → «خلص» | hamed | ✅ chair moves to serving then free; customer appears under «خلصوا ومحتاجين فاتورة» |
| Checkout | hamed | ✅ «احسب» opens the sale with the service filled; «ادفع ١٠٠ جنيه» saves receipt #5 (cash, «حجز إحلقلي») |
| Ticket after service | c1 | ✅ «خلصت. نعيمًا!», queue number 3; review form; 5-star review sent, «عدّل تقييمك» shows; booking listed under «السابقة» |
| Admin sign-in `/admin/login` (email + password) | admin@ehlaqly.test | ✅ dashboard; numbers exclude test shops by design |
| Marketing summary (A3.10) | admin | ✅ «ملخص التسويق والدعوات» loads all cards, CSV/Excel/PDF buttons |
| Free days + shop discount forms (A3.7) | admin | ✅ «أيام مجانية وخصم» opens both forms with their rules text; not submitted (would change a team shop's plan) |
| Payments review | admin | ✅ summary cards, pay accounts, coupon tabs |

Second pass (same day, Staging on `3710cd2`, which includes #508 and #514):

| Journey | Account | Result |
| --- | --- | --- |
| Basic-plan desk | owner maher (Pixel 7) | ✅ bar «الطلبات / سجل الطلبات / المزيد»; no queue, sale or money screens (R5.5); counter «من ٥٠٠» |
| Basic booking cycle | c2 → maher | ✅ «اقبل», then «تم تقديم الخدمة» (Basic finishes from the request card, no queue); c2 sees «خلصت»; today's numbers 1 customer / 80 EGP after reload |
| Second live booking | c2 | ✅ refused with «عندك حجز شغال بالفعل.» (`booking_active`) |
| Worker with role `barber` | worker (Pixel 7) | ✅ shop switcher (Hamed / Maher); no «الحسابات» or «التقارير»; «إعدادات المحل» shows only «ملفي» (own profile, leave, advance) and read-only shop data («صاحب المحل بس اللي يعدّل») |
| Admin finance workspace (#508) | admin, desktop + Pixel 7 | ✅ «الملخص / المصاريف / الخزائن / الفواتير / التقارير» all open; no horizontal scroll on mobile |

Seen on Staging only: a request from 8 Dec was still «طلب جديد» with the 10-minute timer, because Staging has no cron to expire requests (expected there). Right after «تم تقديم الخدمة» the requests view still showed «٠ زبون خلص» until a reload (B-06, fixed in #518: rechecked on Staging, the counter went 1 → 2 right after «تم تقديم الخدمة» without a reload).

Not covered: saving free days / a deal / a refund-stop from the screen (covered by DB tests and the Staging rollback rehearsal).

### Not tested this round (needs the owner or a device)

- Signed-in journeys on production: no test credentials used there by rule (done on Staging, above).
- Real WhatsApp OTP, Google OAuth, payments (manual transfer confirmation), push on a real Android device, Play closed test.
- Railway deployed SHA: Railway dashboard needs the owner's sign-in from this machine.
