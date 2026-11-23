/**
 * Migrations run in file-name order (db-migrate.cjs, the PGlite tests, a fresh database), so a new
 * migration must sort AFTER every existing one. "Current UTC time" is not enough: older files were
 * given future dates, and a file named "now" would sort before them.
 *
 * Usage (CI runs this on every pull request):
 *   node scripts/migration-order.cjs check <git-ref>
 * Fails when a migration that is not in <git-ref> (e.g. origin/main) sorts before that ref's latest one.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = path.join(__dirname, '..', 'supabase', 'migrations');

/** Migration file names on disk, in the order they run. */
function migrationFiles(dir = DIR) {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
}

/** Files in `all` that are not in `existing` and would run before the latest of `existing`. */
function outOfOrder(existing, all) {
  const known = new Set(existing);
  const latest = [...existing].sort().pop();
  if (!latest) return [];
  return all.filter((f) => !known.has(f) && f <= latest);
}

const pad = (n) => String(n).padStart(2, '0');
const stampOf = (d) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
const dateOf = (s) =>
  new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14)));

/** Timestamp for a new migration: the current UTC time, or one second after the latest file if that is later. */
function nextStamp(files, now = new Date()) {
  const latest = [...files].sort().pop();
  const afterLatest = latest ? new Date(dateOf(latest.slice(0, 14)).getTime() + 1000) : now;
  return stampOf(afterLatest > now ? afterLatest : now);
}

module.exports = { migrationFiles, outOfOrder, nextStamp };

if (require.main === module && process.argv[2] === 'check') {
  const ref = process.argv[3];
  if (!ref) { console.error('Usage: node scripts/migration-order.cjs check <git-ref>'); process.exit(2); }
  const listed = execFileSync('git', ['ls-tree', '--name-only', ref, 'supabase/migrations/'], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
  const existing = listed.split('\n').map((l) => path.basename(l.trim())).filter((f) => f.endsWith('.sql'));
  const bad = outOfOrder(existing, migrationFiles());
  if (bad.length) {
    console.error(`These migrations would run before ${existing.sort().pop()} (the latest on ${ref}):`);
    for (const f of bad) console.error('  ', f);
    console.error('Rename them with a later timestamp: node scripts/new-migration.cjs <name> picks one.');
    process.exit(1);
  }
  console.log(`Migration order OK (new files sort after the latest on ${ref}).`);
}
