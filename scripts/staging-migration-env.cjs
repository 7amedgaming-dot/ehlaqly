/** Prepare a private .env.local for the existing staging migration runner.
 * Refuse production URLs, ambiguous routing options, transaction pooler and missing secrets.
 * Never print the connection string, password or parser errors.
 */
const fs = require('node:fs');
const STAGING_REF = 'skqqziqnfvfwjjdbqavc';

function validStagingUrl(raw) {
  if (typeof raw !== 'string' || !raw || /[\x00-\x20\x7f]/.test(raw)) return false;
  try {
    const url = new URL(raw);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.password ||
        url.port !== '5432' || url.pathname !== '/postgres' || url.hash) return false;
    for (const [key, value] of url.searchParams) {
      if (key !== 'sslmode' || !['require', 'verify-ca', 'verify-full'].includes(value)) return false;
    }
    if (url.searchParams.getAll('sslmode').length > 1) return false;
    const direct = url.hostname === `db.${STAGING_REF}.supabase.co` && url.username === 'postgres';
    const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) &&
      url.username === `postgres.${STAGING_REF}`;
    return direct || pooler;
  } catch {
    return false;
  }
}

if (require.main === module) {
  const raw = process.env.STAGING_DATABASE_URL;
  if (!validStagingUrl(raw)) {
    console.error('Missing or invalid STAGING_DATABASE_URL: expected the staging Supabase session pooler/direct URL on port 5432.');
    process.exit(1);
  }
  try {
    fs.writeFileSync('.env.local', `STAGING_DATABASE_URL=${raw}\n`, { mode: 0o600, flag: 'wx' });
  } catch {
    console.error('Could not create a private temporary .env.local; refusing to overwrite an existing file.');
    process.exit(1);
  }
}
module.exports = { validStagingUrl };
