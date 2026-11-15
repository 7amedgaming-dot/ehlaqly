/**
 * Applies the SQL files in supabase/migrations to the Supabase database, in order, once each.
 * Reads POSTGRES_URL_NON_POOLING from .env.local (never printed). Usage: node scripts/db-migrate.cjs [--check]
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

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
  const env = loadEnv();
  const url = env.POSTGRES_URL_NON_POOLING || env.POSTGRES_URL;
  if (!url) throw new Error('POSTGRES_URL_NON_POOLING is missing in .env.local');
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
