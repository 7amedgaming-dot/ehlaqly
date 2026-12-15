# BUG_REPORT — Ehlaqly

One row per finding. Status: 🔴 open · 🟡 open, low impact · ✅ fixed (with PR/commit). Newest first. GitHub issues stay the source for P0/P1 items; this file is the quick list.

| ID | Found | Area | Finding | Impact | Status / next step |
| --- | --- | --- | --- | --- | --- |
| B-05 | 2026-12-15 | Release | Production Railway runtime could not be read from this machine (no Railway sign-in). HANDOFF last recorded Production on `3ce5204`, while `main` is `6181f82`: the «الخزائن» screen (#487, migration already applied) and #493–#500 are not live until a Deploy. | Admin features merged but not visible | 🔴 Owner (or a session with Railway access): Deploy latest `main` after its CI is green, then check `/`, `/api/health`, `/login`, `/admin`. |
| B-04 | 2026-12-15 | PWA | `/sw.js` did not register inside the desktop app's in-app browser («An unknown error occurred when fetching the script»). `/sw.js` itself returns 200. Most likely the embedded browser, not the site. | Unknown until checked on a real browser | 🟡 Check `navigator.serviceWorker.getRegistrations()` in real Chrome desktop + Android Chrome. Close if it registers there. |
| B-03 | 2026-12-15 | Explore | The location sheet appears a few seconds after a dimmed empty screen on `/explore` in the in-app browser. The pane was hidden (background-throttled), so timing may be the pane's. | Possible first-visit delay | 🟡 Measure on a real phone (Lighthouse mobile). |
| B-02 | 2026-12-15 | Performance / Supabase | The shop page makes 11 separate RPCs on open (`app_flags`, `banners_now`, `shop_reviews`, `shop_loyalty`, `shop_book_window`, `shop_queue_state`, `shop_hours_get`, `shop_barbers`, `shop_extras`, `shop_worker_prices`, `shop_custom_services`). Each < 300 ms, run in parallel. | 11 requests per shop view on Supabase Free | 🟡 Improvement: one `shop_page_boot(slug)` RPC like `desk_boot` (migration + types + `LiveShop.tsx`). Own PR. |
| B-01 | 2026-12-15 | Code quality | `npm run lint`: 0 errors, 157 warnings. 104 `react-hooks/set-state-in-effect`, 13 `refs`, 8 `immutability`, 8 `purity`, 9 `no-img-element`, 5 `exhaustive-deps`, 4 `no-location-assign`. Read the non-trivial ones (`Invoice.tsx`, `LiveShop.tsx`, `NearbyBarbers.tsx`): none is a live bug. | React Compiler skips those components | 🟡 Clean up per file when touched; don't bulk-edit. |

## Known open issues (GitHub)

- #356 **P0**: real provider identity retirement and same-provider OAuth re-registration after account deletion. Synthetic checks passed; real provider check not done.
- #368: Subscription V2 UX, deferred until the new plans are ready.
- #501: Subscription V2 phase 12, protected checkout, add-on orders and cutover.
