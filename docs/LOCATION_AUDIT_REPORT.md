# Location audit report

Date 2026-12-10. Read-only against production (no writes).

## Code
| Finding | Where | Fix |
|---|---|---|
| Customer default place = Maadi when nothing chosen | `src/lib/catalog.ts` `HOME`, `session.tsx` | removed; `location: null` |
| GPS asked on every landing open | `Landing.tsx` | removed |
| Admin map starts on downtown, Leaflet + tile.openstreetmap.org | `AdminGeo.tsx` | MapLibre + OpenFreeMap |
| Shop page OSM iframe | `LiveShop.tsx` | `MapView` |
| `maps/search` links (text search, not the pin) | ShareView, AdminPendingShops, LiveShop, NearbyBarbers, ticket-details | `directionsUrl(lat,lng)` |
| Branch could keep the main shop's pin | DB | trigger `shops_branch_place` |
| Registration: shop then place in two calls (pin could stay default) | `barber/page.tsx` | `register_shop` |
| No swapped / outside-Egypt / default check on old rows | DB | `location_issue` |

## Production data (`node scripts/location-dry-run.cjs`, 2026-12-10)
- Shops (not deleted): **17**; branches: **0**. Status now: legacy 16, ok 1.
- No issue: **13**. Issues: text_mismatch **3**, default **1**. Would change **4**, would hide **4**:
  - صالون البرنس: address in Hurghada, pin in Giza → mismatch
  - Lala barber shop: address in Suez, pin in Cairo → mismatch
  - ElShita: address in Sohag (El Balyana), pin in Giza → mismatch
  - AZ3 | ازعرينا: pin on the downtown default point → invalid
## Update after the migration (live functions, 2026-12-10 03:06 UTC)
- Shops: **20**, branches **0**; status legacy 18, ok 2. No issue **14**; text_mismatch **3**, default **3**; would hide **6**: the 4 above plus `Hamed (test)` and `Maher (test)` (seed-dev test shops back on production, pins on default points).

- Owners to confirm: those **4** (notice once, after apply), plus the 12 other `legacy` shops through the soft prompt.
- Customers: places live only on the device; **0** stored on the server, nothing to update.
