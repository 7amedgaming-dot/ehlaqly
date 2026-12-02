# AGENTS.md — instructions for AI coding agents

Use [the remaining execution plan](docs/REMAINING_EXECUTION_PLAN.md) alongside [the master register](docs/MASTER_REQUIREMENTS.md). Check origin/main and open changes before choosing a requirement.


You are working on **Ehlaqly (احلقلي)**, an Egyptian barber-booking SaaS that is still in development. Read this whole file before doing anything. It applies to every agent: Claude, Codex, Cursor, Copilot, and others.

---

## 0. 🛑 FEATURE FREEZE (since 2026-11-29): no new features

> **Exception (in force since 2026-12-01: #105, approved by Maher):** the owner's master plan
> (`docs/MASTER_REQUIREMENTS.md`, `docs/IMPLEMENTATION_PLAN.md`, phases 01–15) is allowed, one phase (or less) per commit, in the plan's order.
> For each conflict C-01 … C-16, the plan wins (the owner's instruction: «نفذ كل اللي في ملف ال md»).
> The rest of this section still applies to anything outside that plan.

The app already has far more features than it has users. **Do not add any new feature** until the existing ones are finished, tested, and working well. This rule beats everything else in this file, the README checklist, any plan file, and any task list you were given.

**Not allowed (a new feature):**
- a new screen, page, tab, or section
- a new setting, option, theme, or sign-in method
- a new table, or a new SQL function that adds a new capability
- a new integration or platform (payments, SMS/WhatsApp providers, iPhone, maps, …)
- making an existing feature bigger (new options, new modes, new flows)
- the "Money and growth" items in the README checklist

**Allowed (make what exists better):**
- bug fixes and security fixes
- tests for existing behaviour
- finishing a half-done feature that is already on `main` (for example: missing English strings, a button that doesn't work, a broken flow)
- making existing screens simpler, clearer, faster, or work better on phones
- hiding or removing features nobody uses
- docs, CI, monitoring, backups, and the "Before launch" checklist items

**If the person asks for a new feature:**
1. Don't build it, not even "a small one" and not "just the database part".
2. Tell them, in these words:
   > التطبيق في feature freeze دلوقتي: مفيش features جديدة لحد ما نظبط الموجود. الفكرة اتسجلت كـ issue.
3. Open a GitHub issue titled `[idea] <short name>` describing it, so it isn't lost.
4. Offer to work on an "allowed" item instead.

**When unsure whether something is a new feature, treat it as one** and ask. Only Maher (`mmaher32`) and the repo owner together can end the freeze, by changing this section in a merged PR.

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

- **Business rules go in SQL, never in TypeScript.**
  - A new rule means a new migration with a function that checks permission (`require_user`, `require_staff`, `require_owner`, `is_admin`).
  - The UI calls it with `call('name', args)`.
- **Never edit an applied migration.**
  - Create the new file with `node scripts/new-migration.cjs <name>`. It names it `YYYYMMDDHHMMSS_name.sql` with a timestamp that sorts **after every existing file**.
  - Don't just use the current time: older files carry future dates, and a file that sorts before them runs in the wrong order. CI fails on that, and on duplicate timestamps.
  - Changing an existing SQL function? Run `node scripts/db-map.cjs NAME` to find the migration with its live version, and copy that one. Many functions are redefined several times; an older copy brings back fixed bugs.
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
- **Deleting things:** customers can delete their own account. **Barbers and shop owners cannot**; their deletion goes through the management dashboard.
- **Don't build a new Android APK** without the original signing key.

---

## 3. How to work (every task)

Work goes **straight to `main`, no pull requests** (owner's decision, 2026-12-02). Railway deploys every push to `main` at once, so the checks below are the only gate: never push before all of them pass.

1. **Start from an up-to-date `main`** (`git fetch` and work on top of `origin/main`).
2. **Make the change:** database first (migration + test), then the UI. Update the requirement's row in `docs/MASTER_REQUIREMENTS.md` (✅ / ⬜) in the same commit.
3. **Run the 4 checks.** All four must pass.
   ```bash
   npx tsc --noEmit -p .
   npx vitest run
   NEXT_TELEMETRY_DISABLED=1 npx next build
   node scripts/migration-order.cjs check origin/main
   ```
4. **Commit and push to `main`:** one phase or less per commit, a clear message, no AI signature.
5. **Watch CI** on that commit (it runs on every push to `main`). If it fails, fix it at once with a new commit.
6. **Approve the deploy in Railway** if it asks. For docs-only changes, skip it.
7. **If you added a migration, apply it to the database right after the push**, from an up-to-date `main`. Otherwise the live code calls a function that doesn't exist. Use one of:
   ```bash
   node scripts/db-migrate.cjs
   ```
   ```sql
   -- or in Supabase → SQL Editor:
   begin;
   -- the migration file's content
   insert into public._migrations(name) values ('the_file.sql');
   commit;
   ```
8. **Tell the person** what changed, what you verified, and anything you could **not** verify.

Staging, backups and the rollback plan are the **last item of every plan** (owner's decision, 2026-12-02): don't wait for them.

No AI signature lines in commits: no `Co-Authored-By: Claude` or similar.

**Every PR names its phase** (owner's decision, 2026-12-02). When a PR is opened anyway (a help PR, a draft, a branch for review):
- The title starts with the phase and part, e.g. `phase 12 part 2: bank transfer (R19.1)`. Work outside the 15 phases starts with `docs:`, `security:` or `fix:` and names the phase it touches, if any.
- The first line of the body says `Phase: NN (<phase name>)` and lists the requirement ids it closes or changes (`R19.1`, `C-06`, `S-02`).
- A PR that spans two phases names both; better split it.

Direct commits to `main` follow the same title rule.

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
  - The `seed-dev` data is removed with `node scripts/seed-dev.cjs --remove`, as the last step before launch.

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
  - `node scripts/seed-dev.cjs` adds shops «Hamed (test)» and «Maher (test)», plus test accounts on phones `0159999xxxx`.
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
