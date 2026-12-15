# BUG_REPORT — Ehlaqly

One row per finding. Status: 🔴 open · 🟡 open, low impact · ✅ fixed (with PR/commit). Newest first. GitHub issues stay the source for P0/P1 items; this file is the quick list.

| ID | Found | Area | Finding | Impact | Status / next step |
| --- | --- | --- | --- | --- | --- |
| B-06 | 2026-12-15 | Barber desk (Basic) | Right after «تم تقديم الخدمة» on the requests view, the summary still showed «٠ زبون خلص»; the home numbers were right after a reload. Seen once on Staging. | Cosmetic, stale counter until refresh | ✅ `HomeSummary` only reloaded on a realtime event or the 60 s poll; it now also reloads when the desk's own request / confirmed / queue counts change (after accept or finish). |
| B-05 | 2026-12-15 | Release | HANDOFF last recorded Production on `3ce5204` while `main` had moved on. | Merged admin features possibly not live | ✅ Checked in the Railway dashboard: Production ACTIVE on `6181f82` (#500), deployed by another session; later `main` commits are docs only. `/`, `/api/health`, `/login`, `/barber`, `/admin`, `/explore`, `/barbers` return 200. |
| B-04 | 2026-12-15 | PWA | `/sw.js` did not register inside the desktop app's in-app browser («An unknown error occurred when fetching the script»). `/sw.js` itself returns 200. Most likely the embedded browser, not the site. | Unknown until checked on a real browser | ✅ Not a site bug: headless Chromium (desktop + Pixel 7 emulation) registers `/sw.js` (scope `https://ehlaqly.com/`), page is controlled after reload, no console errors. The in-app browser pane blocks service workers. |
| B-03 | 2026-12-15 | Explore | The location sheet appears a few seconds after a dimmed empty screen on `/explore` in the in-app browser. The pane was hidden (background-throttled), so timing may be the pane's. | Possible first-visit delay | ✅ Not a site bug: Pixel 7 emulation, the sheet shows together with the heading (1.1 s fast network; 2.1 s with 4G-like network + CPU ×4). The delay was the hidden pane's throttling. |
| B-02 | 2026-12-15 | Performance / Supabase | The shop page makes 11 separate RPCs on open (`app_flags`, `banners_now`, `shop_reviews`, `shop_loyalty`, `shop_book_window`, `shop_queue_state`, `shop_hours_get`, `shop_barbers`, `shop_extras`, `shop_worker_prices`, `shop_custom_services`). Each < 300 ms, run in parallel. | 11 requests per shop view on Supabase Free | ✅ `shop_page_boot(uuid)` (migration `20261215163750_shop_page_boot.sql`): one request returns the 8 shop parts; a missing/failed part falls back to its own call. Staging rehearsal (rolled back, as anon): all 8 parts equal. |
| B-01 | 2026-12-15 | Code quality | `npm run lint`: 0 errors, 157 warnings. 104 `react-hooks/set-state-in-effect`, 13 `refs`, 8 `immutability`, 8 `purity`, 9 `no-img-element`, 5 `exhaustive-deps`, 4 `no-location-assign`. Read the non-trivial ones (`Invoice.tsx`, `LiveShop.tsx`, `NearbyBarbers.tsx`): none is a live bug. | React Compiler skips those components | 🟡 Clean up per file when touched; don't bulk-edit. |

## Known open issues (GitHub)

- #356 (Staging lifecycle + phone re-registration verified 2026-12-15; Google re-registration still open; owner 2026-12-15: leave the 25 Production tombstones as they are) **P0**: real provider identity retirement and same-provider OAuth re-registration after account deletion. Synthetic checks passed; real provider check not done.
- #368: Subscription V2 UX, deferred until the new plans are ready.
- #501: Subscription V2 phase 12, protected checkout, add-on orders and cutover.
