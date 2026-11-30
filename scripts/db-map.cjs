#!/usr/bin/env node
/**
 * Which migration holds the live version of each SQL function.
 * Many functions are redefined in later migrations; the last file (in file-name order) that defines one wins.
 *
 *   node scripts/db-map.cjs              every function → its latest file
 *   node scripts/db-map.cjs book cancel  only these functions
 *   node scripts/db-map.cjs --check      exit 1 if a function named in CLAUDE.md's "Latest versions" line points at the wrong file
 *
 * Reads files only; never touches a database.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'supabase', 'migrations');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

/** Strips SQL comments so a function named in a comment is not counted. */
const stripComments = (sql) => sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');

const latest = new Map();
const re = /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s*\(/gi;
for (const f of files) {
  const sql = stripComments(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const m of sql.matchAll(re)) latest.set(m[1].toLowerCase(), f);
}

/** "20261212000109_shop_breaks.sql" → "shop_breaks" (the short name CLAUDE.md uses). */
const short = (f) => f.replace(/^\d+_/, '').replace(/\.sql$/, '');

const args = process.argv.slice(2);
if (args[0] === '--check') {
  const md = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
  const line = md.split('\n').find((l) => l.includes('Latest versions'));
  if (!line) { console.error('CLAUDE.md has no "Latest versions" line.'); process.exit(1); }
  let bad = 0;
  // Each group looks like: `a`, `b` → `file`
  for (const g of line.matchAll(/((?:`[a-z_*]+`(?:,\s*)?)+)\s*→\s*`([a-z_0-9]+)`/g)) {
    const names = [...g[1].matchAll(/`([a-z_*]+)`/g)].map((x) => x[1]).filter((n) => !n.includes('*'));
    for (const n of names) {
      const f = latest.get(n);
      if (!f) { console.error(`✗ ${n}: no migration defines it`); bad++; continue; }
      if (short(f) !== g[2]) { console.error(`✗ ${n}: CLAUDE.md says ${g[2]}, latest is ${f}`); bad++; }
    }
  }
  if (bad) { console.error(`${bad} wrong entr${bad === 1 ? 'y' : 'ies'}. Run: node scripts/db-map.cjs <name>`); process.exit(1); }
  console.log('CLAUDE.md "Latest versions" matches the migrations.');
  process.exit(0);
}

const names = args.length ? args.map((a) => a.toLowerCase()) : [...latest.keys()].sort();
let missing = 0;
for (const n of names) {
  const f = latest.get(n);
  if (!f) { console.log(`${n}\t(not defined in any migration)`); missing++; }
  else console.log(`${n}\t${f}`);
}
process.exit(missing && args.length ? 1 : 0);
