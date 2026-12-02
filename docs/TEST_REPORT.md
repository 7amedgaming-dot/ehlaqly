# Test evidence

## Phase 11 catalog and stock entries

Ran npm ci, the Vitest suite on an isolated in-memory PostgreSQL instance, the production Next build, TypeScript and the migration order check against origin/main. All 413 tests across 51 files passed. TypeScript was rerun after the build generated route declarations.

The two new tests cover atomic rollback on a duplicate barcode, repeated catalog submission, preserving the initial stock, owner-only writes, packs, a changed pack size, stale count correction, empty stock, damage, loss, repeated submissions and the anonymous execute grant. Independent PostgreSQL connections and device scanners were not exercised by these tests. Production checks use read-only metadata and public pages.
