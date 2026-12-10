# OpenStreetMap import

Script `scripts/import-osm.cjs`. Source: the Geofabrik Egypt extract (`https://download.geofabrik.de/africa/egypt-latest.osm.pbf`, ~180 MB, free). No Overpass or Nominatim calls. Data © OpenStreetMap contributors, ODbL: attribution is on every map and listing.

- Takes `shop=barber`, `amenity=barber`, `shop=hairdresser` (not women-only); nodes and building ways (centroid). Only named places inside Egypt.
- Upsert by OSM id (`source_id`) into `listings` with source, governorate, nearest city, `synced_at` = the extract date. Places gone from the extract get `removed_at` (hidden, kept). Repeatable.
- After the write `listings_find_matches()` marks a place ≤ 150 m from a registered shop, or same name ≤ 1 km, as a possible duplicate for the admin. Never merged automatically; hidden from customers until decided.

## Run
```
node scripts/import-osm.cjs --file D:/ehlaqly-osm/egypt-latest.osm.pbf --dry      # report only
node scripts/import-osm.cjs --file D:/ehlaqly-osm/egypt-latest.osm.pbf --staging  # staging DB
node scripts/import-osm.cjs --file D:/ehlaqly-osm/egypt-latest.osm.pbf            # production (after migration + owner OK)
```

## Dry run against production (2026-12-10)
Extract dated 2026-12-09T21:20:55Z (md5 1ef8f7186432d5d37f3eb095f016b8cb). 166 barber entries (4 buildings) → **83** named in Egypt (9 with a phone): **39 new, 44 updated, 0 gone**. Coverage **16 / 27** governorates (Cairo 38, Alexandria 13, Red Sea 12, Giza 6, Sharqia 2, Sohag 2, others 1). 20 s. Nothing written.

## Import on production (2026-12-10)
Same extract, written: **83** saved (39 new, 44 updated), 0 gone, 0 possible duplicates; all 83 have `synced_at` and are shown. 17 s.
