# Deployment evidence

| Revision | Railway | Supabase | Public checks |
|---|---|---|---|
| 9ae21de | Production deployment 8211254429 successful, GitHub CI successful | All 103 migration filenames through 159 present | /api/health and /barber returned 200 |

The catalog and stock patch adds defaults to existing items, expands accepted movement reasons, and retains the existing RPCs. Existing clients can keep using them after the migration. To roll back the UI, keep the additive schema and movement history in place. Record the new deployment after the exact revision and database ledger are confirmed.
