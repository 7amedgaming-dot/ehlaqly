# Location System 2.0

Phase 15. Branch `feat/location-system-v2`, migration `supabase/migrations/20261212000358_location_system_v2.sql`. Builds on #304 / #310 (migrations 354, 355).

## What changed
- **No fake place.** The old session default (Maadi, `HOME` in `catalog.ts`) is gone; the customer has no location until they pick one. The landing page no longer asks for GPS on every open.
- **Location service** `src/lib/location.ts`: `locate()` with timeout, `denied / timeout / unavailable / unsupported / low_accuracy (> 1000 m)` and Arabic messages. The last choice is kept on the device with its source (`gps`, `area`, `map`); `area` and `map` mark distances as approximate. Customer places are never sent to or stored on the server beyond the search request.
- **Maps** `src/components/MapView.tsx`: MapLibre GL JS + OpenFreeMap (light `liberty`, dark `dark`), OSM attribution, RTL text plugin self-hosted, clustering, Ehlaqly vs external pins, «ابحث في المنطقة دي», a fallback text when the map fails (the list keeps working). Leaflet and `tile.openstreetmap.org` removed. Directions only through `directionsUrl()` in `src/lib/maps.ts` (`google.com/maps/dir/?api=1&destination=LAT,LNG`); no Google Maps / Places API used.
- **Search** `shops_search` (server, Haversine with a bounding-box prefilter): radius 1 / 3 / 5 (default) / 10 / 20 km, pages of 20, by name / governorate / city / service, no distance without a location. `/api/nearby` calls it; the client cancels old requests (AbortController + key guard) so stale results never show.
- **Shop place check** `location_issue(shop)`: missing, invalid_coords, outside_egypt, swapped, default (downtown / Maadi / governorate or city centre), branch_copy, gov_mismatch, text_mismatch. Statuses: `verified`, `ok` (owner confirmed), `legacy` (unverified), `review`, `invalid`, `mismatch`, `missing`. `location_listed()` hides invalid / mismatch / missing / review from `nearby_shops`, `areas_live`, `shops_search` and refuses new online bookings (hint `location_unverified`); the desk, POS, accounts and in-shop bookings keep working.
- **History** `shop_location_log` (trigger): every place or status change with who (create / owner / admin / audit) and the note.
- **Registration** `register_shop`: shop + checked place in one call (no default pin, inside the governorate; a far pin only with the barber's OK, then `review`). The draft (shop name, step, governorate, city, address, pin) survives a reload.
- **Branches** trigger `shops_branch_place`: a branch on the main shop's pin becomes `missing` (note `branch_copy`).
- **Owner prompt** `LocationNotice`: «محتاجين نأكد موقع محلك 📍» with «تحديث عنوان وموقع المحل» / «لاحقًا» (asked again the next day; no «later» while hidden). The notice from the server (`location_ask_owner`) goes at most once a day.
- **Customer prompt** «خلينا نجيبلك أقرب حلاق 💙»: «استخدم موقعي» / «اختار منطقتك» / «تصفح من غير موقع». Empty state «لسه مفيش حلاقين في النطاق ده.» with wider radius / browse options.
- **External places** (OpenStreetMap): see [OSM_IMPORT_GUIDE.md](OSM_IMPORT_GUIDE.md). Cards show real data only, no booking button, «ده محلك؟ سجله على احلقلي».
- **Admin «إدارة المواقع الجغرافية»** (`AdminShopLocations.tsx`, tab «الخريطة»): counts, dry run then «طبّق», map, filters (status / hidden / governorate / text), confirm, reject with reason (owner notified), edit city + pin, recheck, bulk notify (deduplicated per day), OSM duplicate review, change log. Admin map (`AdminGeo`) moved to MapLibre.

## Not done
- Customers' saved device places from before this change are dropped when they lack a source (they see the prompt again). Nothing to migrate on the server: customer places were never stored there.
- Google Places provider: not added (no key, needs the owner's OK for a paid API). `src/lib/maps.ts` keeps the provider in one place.
