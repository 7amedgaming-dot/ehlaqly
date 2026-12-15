# TESTING_REPORT — Ehlaqly

Update this file after every test round. Newest round first. Only write what was actually run; say what was not.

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

### Not tested this round (needs the owner or a device)

- Signed-in journeys (customer booking end to end, barber desk, admin): no test credentials used against production by rule; Staging walkthrough still an open launch gate.
- Real WhatsApp OTP, Google OAuth, payments (manual transfer confirmation), push on a real Android device, Play closed test.
- Railway deployed SHA: Railway dashboard needs the owner's sign-in from this machine.
