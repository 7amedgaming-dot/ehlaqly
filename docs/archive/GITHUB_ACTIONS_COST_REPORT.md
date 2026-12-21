# GitHub Actions budget report — 2026-12-12

## Baseline (verified from main 09765e54)
- CI triggers on main push and pull_request and runs a single full job: migration ordering (PR), npm install/audit, TypeScript, lint, Vitest, build, Playwright browser install and E2E. E2E's fixture server builds again with its own env; preserve this until an equivalent one-build integration test is proven. npm cache already exists. No general PR branch push double-trigger is present.
- No CI concurrency group, so superseded runs can continue. Latest 30 listed workflow runs all failed (15:10–16:11 UTC); issue #361 confirms a billing/allowance startup blocker. They are not proof of paid minutes used or of failed code tests.
- Uptime was scheduled every 10 minutes (144 scheduled runs/day; about 4,320 in a 30-day month). Hourly schedule proposes 24/day (720 in 30 days), 83.3% fewer scheduled checks. This is a theoretical run-count reduction, not measured dollars or minutes; monitoring can take up to an hour or longer if GitHub delays jobs. Keep manual check and all three endpoints. Prefer restoring a 10-minute cadence via a verified free external monitor later, rather than declaring hourly equivalent.
- Nightly backup stays scheduled and isolated on hosted runner; latest backup reportedly blocked too. Restore/backup verification is a release blocker. Android/iOS retain their existing path filters and secret separation. Do not run production backup/signing on the CI VM.
- Owner's screenshots showed included allowance exhausted and no paid budget. Current billing settings were not editable via repo connector; no spending change requested or made.

## Optimization prepared
- Same required CI/check job and full suite. PR-only concurrency cancellation; no skipped-success shortcut and no paths-ignore for required checks.
- Opt-in variable + reviewed same-repo PR label routes to dedicated isolated runner; default remains hosted. Main pushes use isolated runner when opted in. Forks remain hosted. Browser dependencies preinstalled on isolated VM, no sudo in that CI job; npm cloud cache remains on hosted only. No extra paid service.
- Full suite retained before every merge per AGENTS.md. Batch related changes and avoid needless intermediate PR commits; later measure test duration and consider safe docs-only checks only after formal test-gate review.
- Hourly uptime (proposed in same PR), backup and release checks unchanged.

## Evidence and measurement after rollout
Record 7/30 days of Actions usage from Billing > Usage and job durations by workflow; compare equivalent number of merged PRs and monitor frequency. Report real compute/storage separately, never infer savings from run counts alone. Target 70–90% lower hosted compute where VM takes over, not guaranteed total bill reduction. Check #361 after first green isolated run.
