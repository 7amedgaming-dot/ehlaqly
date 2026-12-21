# Location migration

Migration `20261212000358_location_system_v2.sql`. Non-destructive: adds columns (`location_note`, `location_checked_at`), statuses, `shop_location_log`, `listing_matches`, listing columns (kind, governorate, city_id, synced_at, removed_at) and functions. No row is changed by the migration itself; no pin is moved.

## Order (after the owner's OK)
1. Merge the PR; from an up-to-date `main`: `node scripts/db-migrate.cjs`.
2. Dry run: `node scripts/location-dry-run.cjs` (or admin «فحص تجريبي»). Show the owner the result.
3. Apply only after the owner saw it: admin «طبّق النتيجة» (`admin_location_audit(true, null)`). Expected today: 4 shops change and get hidden, 4 notices.
4. OSM import: `node scripts/import-osm.cjs --file <extract> --dry`, then without `--dry`.

## Rules of the check
- `legacy` takes any issue; `ok` / `review` only hard problems (invalid / missing); `verified` is never changed by the audit.
- No guessing: an issue hides the shop and asks the owner; it never moves the pin.
