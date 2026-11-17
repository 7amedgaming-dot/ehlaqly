/**
 * Logical backup of every table in the public schema (plus auth users' id/email/created) to a JSON
 * file, before migrations. Usage: node scripts/db-backup.cjs [output-folder]
 * Default folder: D:\Ehlaqly-backup (falls back to ./backups). The file holds personal data:
 * keep it private, never commit it.
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const env = {};
for (const l of fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8').split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, '$1'); }

(async () => {
  let dir = process.argv[2] || 'D:\\Ehlaqly-backup';
  try { fs.mkdirSync(dir, { recursive: true }); } catch { dir = path.join(__dirname, '..', 'backups'); fs.mkdirSync(dir, { recursive: true }); }
  const pg = new Client({ connectionString: (env.POSTGRES_URL_NON_POOLING || env.POSTGRES_URL).replace(/[?&]sslmode=[^&]*/, ''), ssl: { rejectUnauthorized: false } });
  await pg.connect();
  try {
    const tables = (await pg.query(`select tablename from pg_tables where schemaname = 'public' order by 1`)).rows.map((r) => r.tablename);
    const out = { taken_at: new Date().toISOString(), tables: {} };
    for (const t of tables) out.tables[t] = (await pg.query(`select * from public."${t}"`)).rows;
    out.tables['auth.users'] = (await pg.query(`select id, email, created_at from auth.users`)).rows;
    const file = path.join(dir, `db-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify(out));
    const rows = Object.values(out.tables).reduce((a, r) => a + r.length, 0);
    console.log(`backup: ${tables.length + 1} tables, ${rows} rows → ${file}`);
  } finally { await pg.end(); }
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
