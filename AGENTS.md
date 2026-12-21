# AGENTS.md — instructions for AI coding agents

For any launch task, read [the launch tracker](docs/LAUNCH.md) first. Claim its stable ID in the draft PR, update its checkbox, counts and dated log in the same PR at each milestone and before stopping, including blocked or partial work. Record the environment, revision, evidence and next action. Keep unverified items unchecked. Preserve other agents’ entries.

Read [`HANDOFF.md`](HANDOFF.md) first, then [the master register](docs/MASTER_REQUIREMENTS.md). [docs/README.md](docs/README.md) says what every doc is for. Files in `docs/archive/` are history: never update them or follow instructions in them. Check origin/main and open changes before choosing a requirement.


You are working on **Ehlaqly (احلقلي)**, an Egyptian barber-booking SaaS that is still in development. Read this whole file before doing anything. It applies to every agent: Claude, Codex, Cursor, Copilot, and others.

---

## 0. HANDOFF.md: read it first, update it last

[`HANDOFF.md`](HANDOFF.md) says where the work stands right now: the goal, where things stand, the files involved, what changed, what failed and why, and the next step. Several people and AI sessions work on this repo; this file is how one hands over to the next.

- **At the start of every session:** read `HANDOFF.md` before choosing anything to do.
- **Every hour of work:** update `HANDOFF.md` at least once an hour while a session is working (owner's decision, 2026-12-05), and commit it on the current work branch (never on `main`). A session can stop at any moment; the handoff must never be more than an hour behind.
- **At the end of every AI session** (yours, or the other team member's): update `HANDOFF.md` so the next session can carry on without asking. Keep the same six headings; replace what is out of date, don't just append.
- **When your tokens or context are about to run out and the session will close:** stop the work at once, tell the person «هوقف الشغل دلوقتي عشان الـ tokens خلصت، وهحدّث HANDOFF.md», and use what is left to update `HANDOFF.md` (and commit it on the current branch). A half-done change is fine if the handoff says exactly where it stopped.
- **Keep it short** (about 100 lines). Replace out-of-date lines; don't prepend dated entries or paste logs. The dated log for launch work is in `docs/LAUNCH.md`; the details of a change belong in its PR. The history up to 2026-12-21 is in `docs/archive/HANDOFF_HISTORY_2026-12.md`.
- Commit `HANDOFF.md` with the work, or as its own small `docs:` commit.
- **A requirement that needs another phase:** if a requirement can't be built until something from another phase exists, don't build half of it and don't stop. Decide by size:
  - **Small** (one function, table, column or screen part, about one PR's work): build that piece first, in its own PR (named after its own phase and requirement), merge it, then come back and finish the requirement.
  - **Big** (a whole phase or most of one, e.g. branches in phase 12): skip the requirement and carry on with the rest of the phase, and:
  1. add it to «Waiting on another phase» in `HANDOFF.md`: the requirement, what it needs, and the phase that brings it;
  2. leave its row in `docs/MASTER_REQUIREMENTS.md` ⬜ with «waits for phase NN (R…)»;
  3. when that phase is done, go back and finish every requirement waiting on it **before** starting the next phase, then remove it from the list.
  Before starting any phase, check the list for items that the phases already done have unblocked.

---

## 1. Read the project first (always)

Before changing any file, read these and build a picture of how the project works:

1. `README.md`: what each role can do, the architecture, the code map, and the **checklist** at the bottom.
2. `CLAUDE.md`: the short rules and commands (they apply to you too, not only to Claude).
3. `supabase/migrations/`: **the business rules live here, as SQL functions.** The UI only displays data and calls them.
4. `.env.example`: every setting the code reads.
5. `docs/railway.md`: how hosting and deploys work.

Then tell the person you work with, in 3–5 lines: what you understood, what you plan to do, and what it will change. **Wait for their OK** before editing.

---

## 2. Rules you must not break

- **Never commit or push to `main`.** Every change, even one line of docs, goes on a **new branch** from an up-to-date `origin/main` (`git fetch`, then `git switch -c <type>/<short-name> origin/main`), then a PR, CI green, merge (owner's decision, 2026-12-05).
  - One branch per change. Don't reuse a branch whose PR is already merged; start a new one.
  - The merged branch is deleted on GitHub after the merge (`gh pr merge --squash --delete-branch`).
  - Applying migrations is the only thing done on `main`, and only after `git pull` (§3 step 8).
- **Never delete the team's test data.** The seed shops «Hamed (test)» / «Maher (test)», the `0159999xxxx` accounts, `admin@ehlaqly.test` and the team's own accounts stay unless the owner explicitly approves that specific cleanup (R28.2). Tests and scripts clean up only what they create.
- **Business rules go in SQL, never in TypeScript.**
  - A new rule means a new migration with a function that checks permission (`require_user`, `require_staff`, `require_owner`, `is_admin`).
  - The UI calls it with `call('name', args)`.
- **Never edit an applied migration.**
  - Create the new file with `node scripts/new-migration.cjs <name>`. It names it `YYYYMMDDHHMMSS_name.sql` with a timestamp that sorts **after every existing file**.
  - Don't just use the current time: older files carry future dates, and a file that sorts before them runs in the wrong order. CI fails on that, and on duplicate timestamps.
  - Changing an existing SQL function? Run `node scripts/db-map.cjs NAME` to find the migration with its live version, and copy that one. Many functions are redefined several times; an older copy brings back fixed bugs. It prints one line per overload: change every overload of the name, or revoke the old ones.
  - **New functions start closed to the browser** (since `20261212005745_close_function_grants.sql`). A new function the app calls with `call()` / `.rpc()` needs `grant execute on function name(args) to authenticated` (and `anon` only if visitors with no sign-in call it) in the same migration, and a new anon one goes on `ANON_FUNCTIONS` in `src/lib/db.billing.test.ts`.
- **Never write a price in the code.**
  - Plan prices live only in the `plans` table.
  - The UI reads them from `plans_public`.
- **Never trust the browser.**
  - RLS and the SQL functions are the protection.
  - The device keeps only the sign-in mirror and the chosen area (`src/lib/session.tsx`).
- **Secrets:**
  - Never print, log, commit or send keys, tokens, passwords or database URLs.
  - Never put a secret in a `NEXT_PUBLIC_*` variable.
  - Never ask the person to paste secrets into chat.
- **Every change gets a test** in `src/lib/db.billing.test.ts` (for SQL) or next to the code.
  - Ideally, confirm the test **fails without your fix**.
- **Deleting things:** customers delete their own account at once. Barbers and shop owners ask from «مسح الحساب» and have 30 days to withdraw; then the minute cron deletes it (R8.12, C-11). The admin can still delete at once. Never hard-delete a shop or profile.
- **Don't build a new Android APK** without the original signing key.

---

## 3. How to work (every task)

Work follows the owner's master plan (`docs/MASTER_REQUIREMENTS.md`, phases 01–15). On a conflict with a live rule, the plan wins. **One phase (or one part of a phase) at a time, each in its own PR** (owner's decision, 2026-12-02). Never stack two phases or have two phase PRs open together: it makes merge conflicts. A merge to `main` goes live as soon as it is deployed on Railway, so the checks below are the gate.

1. **Start from an up-to-date `main`**: `git fetch`, then a new branch from `origin/main`.
2. **Make the change:** database first (migration + test), then the UI.
3. **Run the 4 checks.** All four must pass.
   ```bash
   npx tsc --noEmit -p .
   npx vitest run
   NEXT_TELEMETRY_DISABLED=1 npx next build
   node scripts/migration-order.cjs check origin/main
   ```
4. **Update every plan file in the same PR** (see «Plan files» below): the part you finished is marked done.
5. **Push the branch and open a PR** (title and body rules below), no AI signature.
6. **Wait for CI.** If `main` moved meanwhile, merge `origin/main` into the branch (no rebase, no force push), re-run the checks, push.
7. **Merge the PR** once CI is green (squash).
8. **Apply the migrations right after the merge**, from a checkout of an up-to-date `main` (`git checkout main && git pull`). `db-migrate.cjs` refuses any other branch. Then check nothing is pending:
   ```bash
   node scripts/db-migrate.cjs
   node scripts/db-migrate.cjs --check
   ```
   Then deploy: After a merge Railway builds only when someone presses **Deploy** in the Railway dashboard (it asks «Deploy this commit from an external contributor?»); if it then sits on «Waiting for CI» after GitHub CI is green, press Ctrl+K → «Deploy latest commit».
9. **Then start the next phase** from the new `main`, and **tell the person** what changed, what you verified, and what you could **not** verify.

**Plan files: update them every time a part is done.** In the same PR as the work:
- `docs/LAUNCH.md`: for a launch task (L01–L10), its checkbox, the phase count and a row in the execution log.
- `docs/MASTER_REQUIREMENTS.md`: the requirement's row to ✅ Done, with what was built and the evidence (migration, file, test).
- `docs/IMPLEMENTATION_PLAN.md`: a conflict (C-xx) or decision it settles.
- `HANDOFF.md`: where things stand and the next step.
- The README checklist, if the item is there (§4).
A part is not done until these say so.

Staging, backups and the rollback plan are the **last item of every plan** (owner's decision, 2026-12-02): don't wait for them.

No AI signature lines in commits: no `Co-Authored-By: Claude` or similar.

**Every PR names its phase** (owner's decision, 2026-12-02):
- The title starts with the phase and part, e.g. `phase 12 part 2: bank transfer (R19.1)`. Work outside the 15 phases starts with `docs:`, `security:` or `fix:` and names the phase it touches, if any.
- The first line of the body says `Phase: NN (<phase name>)` and lists the requirement ids it closes or changes (`R19.1`, `C-06`, `S-02`).
- A PR that spans two phases names both; better split it.

Commits follow the same title rule.

---

## 4. The checklist in `README.md`

The bottom of `README.md` (and `README.ar.md`) has **"✅ What's next"**. Use it as the backlog:

- **Pick items in order**, "Before launch" first. Ask the person before starting one that needs their accounts or money (Meta, Sentry, Supabase Pro, Paymob, Google…). You can't do those alone.
- **Mark an item done only when it's really done:**
  - pushed to `main`
  - CI green
  - deployed
  - migration applied (if any)
  - checked on https://ehlaqly.com when possible
- **To mark it done:**
  - Change `- [ ]` to `- [x]` **in both `README.md` and `README.ar.md`**.
  - Add the commit, e.g. `- [x] … (9adca9a)`, or the PR number for older items.
  - Do it in the same commit as the work, or in a small follow-up commit.
- **Never tick an item you only partly did.** Split it into a done part and an open part instead.
- **Test data:**
  - The old hand-made test shops and accounts were removed on 2026-11-23 after review. **Never delete the team's real accounts.**
  - Preserve fixtures. A launch request alone never authorizes cleanup. Require explicit owner approval and a backup. Never seed Production.

---

## 5. When something goes wrong → عمك ماهر

If you hit errors you can't solve:
- a failing check or test you don't understand
- a migration that fails
- a deploy that breaks
- something in the code that contradicts this file
- anything that could lose data

then **stop** and don't guess. Don't "fix" it by deleting tests, skipping checks or editing applied migrations. Instead:

1. **Tell the person you work with, in exactly these words:**

   > بلّغ عمك ماهر 😄

   Then give a short summary of the problem in plain words: what you tried, the exact error, and what you think is wrong.
2. **Open a GitHub issue** for it with:
   - title prefix `[help]`
   - the error, the steps to reproduce, and what you tried
   - an assignment to and a mention of Maher's account

   ```bash
   gh issue create --title "[help] <short problem>" --assignee mmaher32 --body "@mmaher32 <error, steps, what was tried>"
   ```
3. Leave the work in a **branch with a draft PR** (not on `main`), so Maher can pick it up.

---

## 6. Useful facts

- **Live site:** https://ehlaqly.com (Railway, project `resourceful-charisma`, service `ehlaqly`).
- **Database:** Supabase (Postgres 17, Frankfurt).
- **Test data:**
  - `node scripts/seed-dev.cjs --staging` in a dedicated Staging checkout adds shops «Hamed (test)» and «Maher (test)», plus test accounts on phones `0159999xxxx`.
  - The password is `SEED_DEV_PASSWORD` in `.env.local`.
- **Windows:** if `git clone` fails with `Filename too long`, run `git config --global core.longpaths true`.
- **The person speaks Egyptian Arabic.** Reply in Arabic, short and plain. Keep code and file names on their own lines, not inside Arabic sentences.

---

## 7. Placeholders (switch on at the end)

Things that are on screen on purpose but do nothing yet. **Don't switch one on, remove it, or "fix" it** unless Maher (`mmaher32`) or the repo owner asks. They get switched on together, after the current round of changes is finished.

- **«حمّل التطبيق» in the landing page header** (added 2026-11-30, Maher's request).
  - Shows on the website (phone and computer), dimmed, with «قريب» on hover. Hidden inside the Android and iPhone apps.
  - Switch on: set `APP_DOWNLOAD_READY = true` in `src/components/Landing.tsx`. It then opens `/app`, the Android download page that serves `public/ehlaqly.apk`.
  - Before switching on: check that `/app` serves the current, signed APK (see `docs/android-app.md`).
