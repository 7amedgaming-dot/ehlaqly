# Deployment report: Location System 2.0

Status: **not deployed**. Waiting for the owner's OK to merge.

- Migration `20261212000358_location_system_v2.sql` is not applied anywhere (production at 357). Apply from `main` after merge.
- Production data unchanged; the dry run was read-only.
- OSM import not written (dry run only).
- Cost: **0**. OpenFreeMap tiles, Geofabrik extract and MapLibre are free; no Google API used. New dependency: `maplibre-gl` (BSD-3); removed `leaflet`.
- After deploy: Railway → Deploy, then the steps in [LOCATION_MIGRATION.md](LOCATION_MIGRATION.md).
