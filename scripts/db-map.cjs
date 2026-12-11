#!/usr/bin/env node
/**
 * Reports the latest migration for each SQL function signature, including overloads.
 * Usage: node scripts/db-map.cjs [name ...]
 * Reads checked-in migrations only.
 */
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const files = fs.readdirSync(dir).filter((file) => file.endsWith('.sql')).sort();
const declaration = /\b(create\s+(?:or\s+replace\s+)?|drop\s+)function\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s*\(/gi;
const stripComments = (sql) => sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');

function parameters(sql, start) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let partStart = start;
  for (let i = start; i < sql.length; i++) {
    const character = sql[i];
    if (quote) {
      if (character === quote && sql[i + 1] === quote) i++;
      else if (character === quote) quote = '';
    } else if (character === "'" || character === '"') {
      quote = character;
    } else if (character === '(' || character === '[') {
      depth++;
    } else if (character === ')' && depth === 0) {
      parts.push(sql.slice(partStart, i).trim());
      return parts.filter(Boolean);
    } else if (character === ')' || character === ']') {
      depth--;
    } else if (character === ',' && depth === 0) {
      parts.push(sql.slice(partStart, i).trim());
      partStart = i + 1;
    }
  }
  throw new Error('Unterminated function signature');
}

function identityType(parameter, dropped) {
  if (/^out\s/i.test(parameter)) return null;
  const identity = parameter.split(/\s+default\s+|\s*=/i, 1)[0]
    .replace(/^(?:inout|in|variadic)\s+/i, '');
  const type = dropped || /^(?:double precision|character varying|timestamp (?:with|without) time zone|time (?:with|without) time zone)$/i.test(identity)
    ? identity : identity.replace(/^(?:"[^"]+"|\w+)\s+/, '');
  return type.trim().toLowerCase()
    .replace(/^public\./, '')
    .replace(/^int(?:eger)?\b/, 'integer')
    .replace(/^int8\b/, 'bigint')
    .replace(/^bool(?:ean)?\b/, 'boolean')
    .replace(/^timestamptz\b/, 'timestamp with time zone')
    .replace(/^decimal\b/, 'numeric')
    .replace(/\([^)]*\)/g, '');
}

const latest = new Map();
for (const file of files) {
  const sql = stripComments(fs.readFileSync(path.join(dir, file), 'utf8'));
  for (const match of sql.matchAll(declaration)) {
    const name = match[2].toLowerCase();
    const dropped = /^drop/i.test(match[1]);
    const types = parameters(sql, match.index + match[0].length)
      .map((parameter) => identityType(parameter, dropped)).filter(Boolean);
    const signature = `${name}(${types.join(', ')})`;
    if (!latest.has(name)) latest.set(name, new Map());
    latest.get(name).set(signature, { file, dropped });
  }
}

const args = process.argv.slice(2).map((name) => name.toLowerCase());
let missing = 0;
for (const name of args.length ? args : [...latest.keys()].sort()) {
  const entries = latest.get(name);
  if (!entries) {
    console.log(`${name}\t(not defined in any migration)`);
    missing++;
    continue;
  }
  if ([...entries.values()].every(({ dropped }) => dropped)) missing++;
  for (const [signature, { file, dropped }] of entries) {
    console.log(`${signature}\t${dropped ? `(dropped in ${file})` : file}`);
  }
}

process.exitCode = Number(missing > 0 && args.length > 0);
