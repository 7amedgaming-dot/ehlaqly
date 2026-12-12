# Marketing handoff

- Existing account screens already share AccountMenu and have a unified-account E2E suite; retain current controls and permissions.
- Added typed social packages (1500/3000/5000), fixed bundles (3000/6000/15000), daily ad budgets and integer-piastre quote function with unit tests.
- Quote rules are proposed: 30% commission discount, 14% catalog tax, minimum 150/day and 3 days. Confirm minimum campaign exception and tax before live orders. Safety caps 100000 EGP/day and 365 days are provisional.
- Not yet exposed in UI. Next: owner-only marketing entry, bilingual catalog, server-side pricing and order persistence with RLS, WhatsApp, admin configuration, verification and in-app ads, help center and full regression. No individual services or bundle calculator.
- No new migration or production pricing changes in this PR. Run CI before merging.
