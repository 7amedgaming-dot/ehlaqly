# Rollback: Location System 2.0

- **App**: Railway → redeploy the previous deployment, or revert the merge commit on `main`. The old app ignores the new columns and functions.
- **Hidden shops**: put them back with admin «أكّد» per shop, or one SQL as admin: `update shops set location_status = 'legacy' where location_status in ('invalid','mismatch','missing');` (the log keeps the history).
- **Migration**: nothing to drop to roll back; it only adds. If needed, `location_listed()` can be redefined to return true in a new migration, which shows every shop again.
- **OSM rows**: `update listings set removed_at = now() where source = 'osm' and synced_at = '<extract date>';` hides an import; rows are never deleted.
