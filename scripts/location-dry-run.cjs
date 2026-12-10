/**
 * Location 2.0 dry run: what admin_location_audit(true) WOULD change, without changing anything.
 * Usage: node scripts/location-dry-run.cjs [--staging] [--json]
 * - Reads the database in one transaction that is always rolled back.
 * - Before migration 20261212000356 is live, the check functions are loaded from the migration file as
 *   temporary functions (pg_temp) inside that transaction, so the result is the same rule the database will use.
 * - Prints shop names and statuses only: no phone, no owner, no customer data.
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const MIGRATION = path.join(__dirname, '..', 'supabase', 'migrations', '20261212000356_location_system_v2.sql');

function loadEnv() {
  const env = {};
  for (const line of fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return env;
}

/** The check block of the migration, as temporary functions. */
function tempCheck() {
  const sql = fs.readFileSync(MIGRATION, 'utf8');
  const block = sql.split('-- >>> location-check')[1]?.split('-- <<< location-check')[0]?.replace(/^[^\n]*\n/, '');   // the rest of the marker line
  if (!block) throw new Error('check block not found in the migration');
  return block.replace(/\b(ar_norm|location_issue|location_status_for)\(/g, 'pg_temp.$1(');
}

(async () => {
  const env = loadEnv();
  const staging = process.argv.includes('--staging');
  const url = (staging ? env.STAGING_DATABASE_URL : env.POSTGRES_URL_NON_POOLING).replace(/[?&]sslmode=[^&]*/, '');
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query('begin');
    const live = (await client.query(`select to_regprocedure('public.location_issue(uuid)') is not null as live`)).rows[0].live;
    const ns = live ? 'public' : 'pg_temp';
    if (!live) await client.query(tempCheck());
    const rows = (await client.query(`
      select s.id, s.name, s.area, s.location_status as now, s.main_shop_id is not null as branch,
             ${ns}.location_issue(s.id) as issue
      from shops s where s.deleted_at is null order by s.created_at, s.id`)).rows;
    for (const r of rows) {
      r.to = r.issue == null ? null : r.issue === 'missing' ? 'missing' : /mismatch$/.test(r.issue) ? 'mismatch' : 'invalid';
      // the same rule as admin_location_audit: never a verified shop; a confirmed one only for a hard issue
      r.change = !!r.to && r.to !== r.now && r.now !== 'verified' && (r.now === 'legacy' || ['invalid', 'missing'].includes(r.to));
    }
    const count = (f) => rows.filter(f).length;
    const report = {
      database: staging ? 'staging' : 'production', checks: live ? 'live functions' : 'migration file (temporary)', at: new Date().toISOString(),
      shops: rows.length, branches: count((r) => r.branch),
      status_now: rows.reduce((a, r) => ({ ...a, [r.now]: (a[r.now] || 0) + 1 }), {}),
      no_issue: count((r) => !r.issue),
      issues: rows.reduce((a, r) => (r.issue ? { ...a, [r.issue]: (a[r.issue] || 0) + 1 } : a), {}),
      would_change: count((r) => r.change),
      would_hide: count((r) => r.change && ['invalid', 'mismatch', 'missing'].includes(r.to)),
      changes: rows.filter((r) => r.change).map((r) => ({ name: r.name, area: r.area, from: r.now, to: r.to, issue: r.issue, branch: r.branch })),
    };
    if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
    else {
      const { changes, ...head } = report;
      console.log(head);
      console.table(changes);
    }
  } finally {
    await client.query('rollback');
    await client.end();
  }
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
