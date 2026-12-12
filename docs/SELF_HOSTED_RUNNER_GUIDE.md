# Ehlaqly — isolated CI runner (zero extra GitHub compute budget)

The owner approved an opt-in self-hosted runner and no paid budget increase on 2026-12-12. This is a setup guide, not evidence that a runner is online. GitHub documents self-hosted runner compute as free; electricity, machine resources, artifact/cache storage and existing service charges are separate. A billing/account restriction could still block a run. Do not increase a budget or make the repository public.

## 1. Prepare an isolated Linux VM on Windows
- Use a disposable Ubuntu 24.04 x86-64 virtual machine (Hyper-V if available, or VirtualBox), with adequate disk space, memory and CPU for the full suite; start with 4 vCPU and 8 GB RAM if the host has capacity. This is a recommendation, not a hard minimum.
- Do not install the runner directly on a daily-use Windows host or a WSL instance with host mounts/interop. No shared folders, clipboard, host SSH agents, Docker socket, browser sessions, production environment files, Supabase credentials, signing keys, Railway CLI login or other secrets. Restrict LAN access; outbound access for GitHub, package registries and dependencies is needed. Use a separate non-admin Linux account for the runner.
- Install Git and Node 22 using official distribution instructions. In a fresh checkout of a reviewed revision, install dependencies with `npm ci`, then as VM administrator install the browser OS dependencies once with `npx playwright install-deps chromium`. The runner job itself must not use sudo. Snapshot a clean, unregistered VM. Do not include credentials or a runner registration in the reusable snapshot.

## 2. Register a disposable runner (repository admin must do this)
- Repository Settings > Actions > Runners > New self-hosted runner > Linux > x64.
  https://github.com/mediazone2025-web/ehlaqly/settings/actions/runners
- Download the exact runner release shown there, verify the checksum shown by GitHub, and use its config command in the VM. Add `--ephemeral --labels ehlaqly-ci-isolated` to the config command. Use the short-lived registration token only inside the VM; never paste it into chat or commit it. Do not install as a persistent service.
- The opt-in CI job expects labels self-hosted, Linux, X64, ehlaqly-ci-isolated. GitHub runner must show Idle before accepting a job. Keep the runner offline until the eligible queued jobs have been reviewed. If the organization supports runner groups restricted to reviewed workflows, use that restriction; repository-level runners can otherwise be targeted by other workflows in the repository. Review all writers and workflow changes, not merely the PR title or label. Do not run untrusted changes.
- Start `./run.sh` only for a reviewed job. Ephemeral registration accepts one job then deregisters. Destroy/revert the VM after each job; register a fresh one for the next verified job. Never attach backup or signing secrets to this VM. Do not move backup, Android signing or iOS to this runner.

## 3. Enable on the GitHub side (only after isolation is ready)
- Settings > Secrets and variables > Actions > Variables:
  https://github.com/mediazone2025-web/ehlaqly/settings/variables/actions
- Create repository variable `EHLAQLY_CI_RUNNER` with value `isolated-linux`.
- Create label `ci:isolated-runner` if needed. Apply it to the CI optimization PR after reviewing its exact head and the trusted workflow. This label triggers CI. The workflow routes a same-repository labelled PR to the isolated runner. Main pushes also route there while the variable is enabled. Unlabelled PRs and fork PRs still use hosted runners; no change to their required test gate. Older PRs must first incorporate the merged CI workflow before the variable can route them.
- Before starting the VM, ensure only the reviewed job is eligible; cancel obsolete or unreviewed queued jobs. Labels and variables are routing controls, not security boundaries. Treat all code on the runner as potentially able to read the machine.
- Verify the actual job logs show the isolated runner and every test passing. If it fails before starting due to the account gate, capture the annotation in #361; the runner is not a guaranteed bypass of account-wide restrictions.
- To revert routing: remove the variable and the label, deregister/remove the runner, destroy the VM. Hosted CI remains budget-limited as before.

## 4. Recovery and release order
1. Prove full CI on the optimization PR, merge only green. Reconcile each old PR with latest main sequentially.
2. Prioritize #363 / #356 deleted-account security, then compatible #358/#359/#364, and #360 V2 after dependency review. #362 documentation must reflect current facts. Check live heads and migration order before any merge. Do not assume earlier SQL tests are full CI.
3. Run full tests on exact merge candidate and post-merge main. Check encrypted backup freshness and test isolated restore before production migrations. Deploy only verified merged commits, staging then production. Keep V2 gate OFF until the full subscription system and transition are ready.
4. Issue #361 closes only after verified working CI; #356 closes only after complete actual security acceptance.

## 5. Local fallback (inside isolated clean checkout)
```bash
npm ci
npm audit --audit-level=high
git fetch origin main
node scripts/migration-order.cjs check origin/main
npx tsc --noEmit -p .
npm run lint
npx vitest run
NEXT_TELEMETRY_DISABLED=1 npx next build
npx playwright install --only-shell chromium
npm run test:e2e
```
Run on a reviewed branch, never copy real .env.local into this VM, and keep the E2E fixture gateway. Local output is useful evidence but does not replace a required GitHub check.

Official references:
- https://docs.github.com/en/billing/concepts/product-billing/github-actions
- https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners
- https://docs.github.com/en/actions/reference/security/secure-use
- https://docs.github.com/en/actions/reference/runners/self-hosted-runners
