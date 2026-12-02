# Test evidence

## Phase 11 catalog and stock entries

Ran npm ci, the Vitest suite on an isolated in-memory PostgreSQL instance, the production Next build, TypeScript and the migration order check against origin/main. All 413 tests across 51 files passed. TypeScript was rerun after the build generated route declarations.

The two new tests cover atomic rollback on a duplicate barcode, repeated catalog submission, preserving the initial stock, owner-only writes, packs, a changed pack size, stale count correction, empty stock, damage, loss, repeated submissions and the anonymous execute grant. Independent PostgreSQL connections and device scanners were not exercised by these tests. Production checks use read-only metadata and public pages.

## Phase 11 costing and stock counts

Ran TypeScript, the full Vitest suite (415 tests, 51 files, PGlite), the production Next build and the migration order check against origin/main. All passed.

The two new DB tests cover shipping spread by value with exact rounding over three lines, the moving weighted average with and without stock on hand, a retried receipt that returns the first purchase without adding stock twice, unwinding the average on void, the valuation report, negative shipping, owner-only receipt and valuation, and anonymous grants. For stock counts they cover one live count per shop, staff counting, a refused staff approval, a locked count after submission, a sale during the count, a retried approval that adds no second move, a cancelled count that changes nothing, history order, an outsider refused, and the internal JSON helper revoked from browser roles. Concurrent connections are not exercised (PGlite is single-connection).

The variant integration test makes two sizes, rejects a duplicate, retries a creation, and checks the cashier receipt and remaining stock of both SKUs. It runs with the existing costing and stock count tests.

## Phase 11 purchase orders, returns and supplier statement

TypeScript, the full Vitest suite (417 tests, 51 files), the production build and the migration order check passed. New DB tests cover: an order moving no stock, duplicate lines refused, over-receipt refused, partial then full receipt at the ordered cost, a retried receipt, a closed order refusing more, cancel after a partial receipt (only what arrived is owed), owner-only writes; returns that lower stock and unwind the average cost, a retried return, the per-purchase cap, void blocked after a return, what is owed after purchase − return − payment, the statement's opening / running / closing balances and empty later period, a bad period, attachment URL validation, owner-only statement and anonymous grants.

## Phase 11 expiry and labels

TypeScript, the full Vitest suite (422 tests, 52 files), the production build and the migration order check passed. The DB test covers expiry dates from supplier invoices and order receipts, a bad date, the report window, FEFO matching after a sale, a manual expired batch, a quantity above stock, owner-only manual entry and the anonymous grant. `code128.test.ts` checks the start / data / check / stop symbols against the standard table, refused input and the quiet zones. The printed label layout was not checked on a physical printer.

## Phase 12 grace and temporary activation

Full Vitest suite 423/423, TypeScript and the migration order check passed. The DB test covers grace 2 days after a manual paid period and the banner's days left, lock after 8 days, an order alone opening nothing, proof opening 7 temporary days with a notification, refusal locking again, no second temporary activation, confirmation giving the paid period, a shop with access not using its temporary days, and the trigger helper revoked from browser roles. The shared test shop is restored afterwards.

## Phase 12 launch offer

Vitest 424/424, TypeScript, production build and migration order check passed. The DB test covers a pre-launch approval running to the set date, moving the date later (lengthens) and earlier (no change), approval after the launch day giving one month, `launch_offer_apply` doing nothing after launch, the first paid month still discounted, bad dates, a non-admin refused and the internal helper revoked. The old «free first month» test now checks at least one month and the end, independent of the launch date.

## Customer experience V2

- TypeScript and the Next.js build pass in the isolated checkout. The stand-in Supabase address cannot provide live plan data while statically generating public pages.
- Vitest passes 440 tests in 55 files, including the existing isolated booking and permission suite, the Google payload normalization tests, and mocked HTTP cases for missing key, malformed coordinates, quota exhaustion and upstream failure.
- Playwright with Edge and in-browser fixtures covers discovery and guest account at 390, 768 and 1280 px, English LTR and dark mode, GPS coordinates and denied permission with manual fallback, external results without an internal booking link, Google quota fallback, the connected-devices route, the queue number and the removal of the QR. The single and group forms send the expected per-person service selections, and the mocked cancellation moves to the cancelled ticket state.
- Physical Android and iOS apps, live Google quotas, real device geolocation accuracy and production booking writes remain unverified. Browser screenshots are from the local server.
