#!/usr/bin/env node
/**
 * Which migration holds the live version of each SQL function, one line per overload.
 * Many functions are redefined in later migrations; the last file (in file-name order) that defines an
 * overload wins. Copy THAT version when a new migration changes a function, or you bring back bugs that
 * were already fixed. A name with several live overloads prints one line for each: check them all.
 *
 *   node scripts/db-map.cjs              every function → its latest file
 *   node scripts/db-map.cjs book cancel  only these functions (exit 1 if one is not live)
 *
 * An overload whose last mention is a `drop function` shows as "dropped in <file>".
 * A `drop function name` with no argument list drops every overload of that name.
 * Reads files only; never touches a database.
 */
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'migrations');

/** Strips SQL comments so a function named in a comment is not counted. */
const stripComments = (sql) => sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');

/** Splits on commas that are not inside brackets or quotes. */
function splitTop(s) {
  const out = []; let depth = 0; let q = null; let cur = '';
  for (const ch of s) {
    if (q) { if (ch === q) q = null; cur += ch; continue; }
    if (ch === "'" || ch === '"') { q = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

const TYPE_START = /^(double|timestamp|timestamptz|time|character|char|varchar|bit|interval|text|int|integer|int2|int4|int8|smallint|bigint|numeric|decimal|real|float|float4|float8|boolean|bool|uuid|jsonb|json|date|bytea|inet|anyelement|anyarray|record|regclass|oid|point|public\.|extensions\.)\b/i;
const ALIAS = { integer: 'int', int4: 'int', bool: 'boolean', 'timestamp with time zone': 'timestamptz', float8: 'double precision', 'character varying': 'varchar' };

/** One argument's type, without its name, mode and default. Output-only arguments are not part of the signature. */
function argType(raw) {
  let a = raw.replace(/\s+/g, ' ').trim().replace(/\s+(default\s|=)[\s\S]*$/i, '').trim();
  const mode = a.match(/^(in|out|inout|variadic)\s/i);
  if (mode) { if (/^out$/i.test(mode[1])) return null; a = a.slice(mode[0].length); }
  const tokens = a.split(' ');
  if (tokens.length > 1 && !TYPE_START.test(a)) a = tokens.slice(1).join(' ');
  a = a.toLowerCase();
  return ALIAS[a] ?? a;
}

/** Reads the argument list that starts at `open` (the index of «(»); returns the types. */
function readArgs(sql, open) {
  let depth = 0;
  for (let i = open; i < sql.length; i++) {
    if (sql[i] === '(') depth++;
    else if (sql[i] === ')' && --depth === 0) {
      return splitTop(sql.slice(open + 1, i)).map(argType).filter((t) => t !== null);
    }
  }
  return [];
}

/** Every overload ever defined: "name(types)" → { name, file, dropped }. */
function mapFunctions() {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const re = /\b(create\s+(?:or\s+replace\s+)?|drop\s+)function\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s*(\()?/gi;
  const latest = new Map();
  for (const f of files) {
    const sql = stripComments(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const m of sql.matchAll(re)) {
      const name = m[2].toLowerCase();
      const dropped = /^drop/i.test(m[1]);
      if (!m[3]) {
        // «drop function name» with no argument list: every overload of that name goes
        if (dropped) for (const [k, v] of latest) if (v.name === name) latest.set(k, { name, file: f, dropped: true });
        continue;
      }
      const types = readArgs(sql, m.index + m[0].length - 1);
      latest.set(`${name}(${types.join(', ')})`, { name, file: f, dropped });
    }
  }
  return latest;
}

if (require.main === module) {
  const latest = mapFunctions();
  const args = process.argv.slice(2).map((a) => a.toLowerCase());
  const names = args.length ? args : [...new Set([...latest.values()].map((v) => v.name))].sort();
  let missing = 0;
  for (const n of names) {
    const all = [...latest].filter(([, v]) => v.name === n).sort(([a], [b]) => a.localeCompare(b));
    if (!all.length) { console.log(`${n}\t(not defined in any migration)`); missing++; continue; }
    if (all.every(([, v]) => v.dropped)) missing++;
    for (const [sig, v] of all) console.log(`${sig}\t${v.dropped ? `(dropped in ${v.file})` : v.file}`);
  }
  process.exit(missing && args.length ? 1 : 0);
}

module.exports = { mapFunctions, argType };
