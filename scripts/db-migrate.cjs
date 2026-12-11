/**
 * Applies the SQL files in supabase/migrations to the Supabase database, in order, once each.
 * Reads POSTGRES_URL_NON_POOLING from .env.local (never printed). Usage: node scripts/db-migrate.cjs [--check] [--staging]
 *
 * Applies only from an up-to-date `main` with no local changes to the migrations: a migration from an
 * unmerged branch must never reach the shared database (that is how 20261204000000_pos.sql got there
 * before its code was merged). --check (read-only) runs from anywhere.
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { Client } = require('pg');
const { outOfOrder } = require('./migration-order.cjs');

/** Why applying from here is not allowed, or null when it is. */
function notFromMain() {
  const git = (cmd) => execSync(`git ${cmd}`, { cwd: path.join(__dirname, '..'), encoding: 'utf8' }).trim();
  try {
    const branch = git('rev-parse --abbrev-ref HEAD');
    if (branch !== 'main') return `you are on «${branch}». Merge it into main first, then apply from main.`;
    if (git('status --porcelain -- supabase/migrations')) return 'supabase/migrations has local changes. Commit them through a PR first.';
    git('fetch -q origin main');
    if (git('rev-parse HEAD') !== git('rev-parse origin/main')) return 'your main is not the same as origin/main. Run git pull first.';
    return null;
  } catch (e) {
    return `could not check git (${e.message.split('\n')[0]}).`;
  }
}

function loadEnv() {
  const file = path.join(__dirname, '..', '.env.local');
  const env = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return env;
}

(async () => {
  if (!process.argv.includes('--check')) {
    const why = notFromMain();
    if (why) { console.error(`Not applying migrations: ${why}`); process.exit(1); }
  }
  const env = loadEnv();
  // --staging: the same migrations into the staging project (STAGING_DATABASE_URL), still only from main
  const staging = process.argv.includes('--staging');
  const url = staging ? env.STAGING_DATABASE_URL : env.POSTGRES_URL_NON_POOLING || env.POSTGRES_URL;
  if (!url) throw new Error(`${staging ? 'STAGING_DATABASE_URL' : 'POSTGRES_URL_NON_POOLING'} is missing in .env.local`);
  // Supabase uses its own certificate authority; the connection is still encrypted.
  const client = new Client({ connectionString: url.replace(/[?&]sslmode=[^&]*/, ''), ssl: { rejectUnauthorized: false } });
  await client.connect();
  const v = await client.query('select version() as v, current_database() as db');
  console.log('connected:', v.rows[0].db, '|', v.rows[0].v.split(',')[0]);
  await client.query('create table if not exists public._migrations (name text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await client.query('select name from public._migrations')).rows.map((r) => r.name));
  const dir = path.join(__dirname, '..', 'supabase', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  if (process.argv.includes('--check')) {
    for (const f of files) console.log(done.has(f) ? 'applied ' : 'pending ', f);
    await client.end();
    return;
  }
  // A pending file that sorts before an applied one would run in a different order here than in the
  // tests and on a fresh database. Refuse instead of applying it out of order.
  const early = outOfOrder([...done].filter((f) => files.includes(f)), files);
  if (early.length) {
    console.error('Not applying: these pending migrations sort before ones already applied:');
    for (const f of early) console.error('  ', f);
    console.error('Rename them through a PR (node scripts/new-migration.cjs picks a later timestamp).');
    await client.end();
    process.exit(1);
  }
  for (const f of files) {
    if (done.has(f)) { console.log('skip    ', f); continue; }
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    try {
      await client.query('begin');
      await client.query(sql);
      await client.query('insert into public._migrations(name) values ($1)', [f]);
      await client.query('commit');
      console.log('applied ', f);
    } catch (e) {
      await client.query('rollback').catch(() => {});
      console.error('FAILED  ', f, '-', e.message);
      process.exitCode = 1;
      break;
    }
  }
  const t = await client.query("select table_name from information_schema.tables where table_schema='public' order by 1");
  console.log('tables:', t.rows.map((r) => r.table_name).join(', '));
  await client.end();
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
