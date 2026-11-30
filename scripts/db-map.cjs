#!/usr/bin/env node
/**
 * Which migration holds the live version of each SQL function.
 * Many functions are redefined in later migrations; the last file (in file-name order) that defines one wins.
 * Copy THAT version when a new migration changes a function, or you bring back bugs that were already fixed.
 *
 *   node scripts/db-map.cjs              every function → its latest file
 *   node scripts/db-map.cjs book cancel  only these functions (exit 1 if one is not live)
 *
 * A function whose last mention is a `drop function` shows as "dropped in <file>".
 * Reads files only; never touches a database.
 */
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

/** Strips SQL comments so a function named in a comment is not counted. */
const stripComments = (sql) => sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');

// Creates and drops, in the order they appear, so "drop then create again" in one file ends as created.
const re = /\b(create\s+(?:or\s+replace\s+)?|drop\s+)function\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s*\(/gi;
/** name → { file, dropped } */
const latest = new Map();
for (const f of files) {
  const sql = stripComments(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const m of sql.matchAll(re)) {
    latest.set(m[2].toLowerCase(), { file: f, dropped: /^drop/i.test(m[1]) });
  }
}

const args = process.argv.slice(2).map((a) => a.toLowerCase());
const names = args.length ? args : [...latest.keys()].sort();
let missing = 0;
for (const n of names) {
  const e = latest.get(n);
  if (!e) { console.log(`${n}\t(not defined in any migration)`); missing++; }
  else if (e.dropped) { console.log(`${n}\t(dropped in ${e.file})`); missing++; }
  else console.log(`${n}\t${e.file}`);
}
process.exit(missing && args.length ? 1 : 0);
