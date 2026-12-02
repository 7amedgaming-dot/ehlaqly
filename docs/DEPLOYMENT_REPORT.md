# Deployment evidence

| Revision | Railway | Supabase | Public checks |
|---|---|---|---|
| 9ae21de | Production deployment 8211254429 successful, GitHub CI successful | All 103 migration filenames through 159 present | /api/health and /barber returned 200 |
| 1493b42 (#138) | Production deployment successful (GitHub deployment status), CI successful | `20261212000201_inventory_costing_and_counts` applied from main; ledger check shows every file through 201 applied | /api/health and /barber 200; anon calls to `stock_count_get`, `inventory_valuation`, `acc_purchase_receive` refused (42501), as recorded by #139 |

The catalog and stock patch adds defaults to existing items, expands accepted movement reasons, and retains the existing RPCs. Existing clients can keep using them after the migration. To roll back the UI, keep the additive schema and movement history in place. Record the new deployment after the exact revision and database ledger are confirmed.

Phase 11 part 2 is additive (new column, two tables, new RPCs; `acc_purchase_add` keeps its signature). Signed-in UI check of the new cards on the live site was not done: it needs a tier-2 test owner session; DB behaviour is covered by the PGlite tests.

The 2026-12-02 documentation reconciliation verified GitHub's Railway commit status for `1493b42` and its [GitHub Actions run](https://github.com/mediazone2025-web/ehlaqly/actions/runs/46795859430). The ledger and smoke results above are prior observations from #139. This reconciliation used repository evidence only.

GitHub also reported Railway success at `bba469a` (catalog variants). Application of migration `20261212000202_catalog_variants` and signed-in functional checks were unverified in this reconciliation.

GitHub reported Railway success at `093e94c` (#142). Application of `20261212000210_purchase_orders_returns_statement` and signed-in purchase/supplier flows were unverified in this reconciliation.
