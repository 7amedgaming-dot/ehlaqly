# AGENTS.md — instructions for AI coding agents

You are working on **Ehlaqly (احلقلي)**, an Egyptian barber-booking SaaS that is still in development. Read this whole file before doing anything. It applies to every agent: Claude, Codex, Cursor, Copilot, and others.

---

## 0. 🛑 FEATURE FREEZE (since 2026-11-29): no new features

> **Exception (proposed 2026-12-01, takes effect only when this PR is merged with Maher's approval):** the owner's master plan
> (`docs/MASTER_REQUIREMENTS.md`, `docs/IMPLEMENTATION_PLAN.md`, phases 01–15) is allowed, one phase per PR, in the plan's order.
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

1. **Open a GitHub issue** that describes the problem or feature.
2. **Create a branch** from an up-to-date `main` (`feat/…`, `fix/…`, `docs/…`).
3. **Make the change:** database first (migration + test), then the UI.
4. **Run the 3 checks.** All three must pass.
   ```bash
   npx tsc --noEmit -p .
   npx vitest run
   NEXT_TELEMETRY_DISABLED=1 npx next build
   ```
5. **Open a pull request** that closes the issue (`Closes #N`). Wait for CI to be green.
6. **Merge only green PRs.** ⚠️ Railway deploys every merge to `main`, **even if CI failed**.
7. **After merge:** approve the deploy in Railway if it asks. For docs-only changes, skip it.
8. **If you added a migration, apply it to the database after merge**, from `main`. Otherwise the live code calls a function that doesn't exist. Use one of:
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
9. **Tell the person** what changed, what you verified, and anything you could **not** verify.

No AI signature lines in commits or PRs: no `Co-Authored-By: Claude` or similar.

---

## 4. The checklist in `README.md`

The bottom of `README.md` (and `README.ar.md`) has **"✅ What's next"**. Use it as the backlog:

- **Pick items in order**, "Before launch" first. Ask the person before starting one that needs their accounts or money (Meta, Sentry, Supabase Pro, Paymob, Google…). You can't do those alone.
- **Mark an item done only when it's really done:**
  - merged to `main`
  - CI green
  - deployed
  - migration applied (if any)
  - checked on https://ehlaqly.com when possible
- **To mark it done:**
  - Change `- [ ]` to `- [x]` **in both `README.md` and `README.ar.md`**.
  - Add the PR number, e.g. `- [x] … (#42)`.
  - Do it in the same PR as the work, or in a small follow-up PR.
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
