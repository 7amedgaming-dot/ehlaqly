# Location test report

2026-12-10, branch `feat/location-system-v2` merged with `origin/main` (`ab0343f`).

- `npx vitest run`: **64 files, 652 tests passed** (DB tests on PGlite with every migration).
- `npx tsc --noEmit -p .`: clean. `next build`: passes. `scripts/migration-order.cjs check origin/main`: OK.
- New DB tests (`db.billing.test.ts`, «Location System 2.0»): Suez address with Cairo pin and Hurghada text → text_mismatch; downtown and Maadi defaults; swapped 32.55,29.97; 0,0; outside Egypt; valid Suez / Alex / Giza; dry run changes nothing, apply logs once and sends one notice, notify dedup per day; hidden shop refuses online booking; owner fix clears it; `register_shop` Suez / Cairo / Giza / Alex ok, default refused, far refused then confirmed → review and hidden, nothing made on refusal; branch on main pin hidden; admin confirm / reject / edit / log / overview; `shops_search` radius snap 7→5, no distance without location, pages, search by name and governorate; System plan shop hidden; OSM duplicate match.
- Unit: `location.test.ts` (GPS denied / timeout / low accuracy, directions URL), `shop-filters.test.ts` (no distance), `ticket-details.test.ts` (directions link), i18n coverage.
- Playwright e2e: 30 passed (area-city, register, workflows updated for the new search radii, `register_shop` and the directions link).
- Browser (local build on production data, read only): `/explore` shows the location prompt, no GPS asked; a shop page draws the MapLibre map with attribution; no console errors.
