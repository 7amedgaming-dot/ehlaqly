# Deployment report: Location System 2.0

Status: **merged** (#318, `4ed1952`) and **migration applied** on production (2026-12-10). Railway deploy: waiting for the owner to press Deploy.

- Migration `20261212000358_location_system_v2.sql` applied on production from `main` on 2026-12-10. No row changed: 18 `legacy`, 2 `ok`, `shop_location_log` empty.
- The audit is not applied yet (needs the owner's OK). Dry run with the live functions, 2026-12-10: 20 shops, 14 fine, 6 would be hidden (see the audit report).
- OSM import written on production 2026-12-10: 83 places (39 new, 44 updated), 0 duplicates.
- Audit apply: to be pressed by the owner in admin «إدارة المواقع الجغرافية» → «فحص تجريبي» → «طبّق النتيجة» after the deploy (a script acting as the super_admin was refused: it would skip the two-step check).
- Cost: **0**. OpenFreeMap tiles, Geofabrik extract and MapLibre are free; no Google API used. New dependency: `maplibre-gl` (BSD-3); removed `leaflet`.
- After deploy: Railway → Deploy, then the steps in [LOCATION_MIGRATION.md](LOCATION_MIGRATION.md).
