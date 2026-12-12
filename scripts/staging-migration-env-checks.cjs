const assert = require('node:assert/strict');
const { validStagingUrl } = require('./staging-migration-env.cjs');
const ref = 'skqqziqnfvfwjjdbqavc';
const prod = 'gpqklmywdycqwcrxexgv';
const pool = 'aws-0-eu-central-1.pooler.supabase.com';
const base = `postgresql://postgres.${ref}:fake%40password@${pool}:5432/postgres`;
for (const url of [base, base + '?sslmode=require', `postgresql://postgres:fixture@db.${ref}.supabase.co:5432/postgres`]) {
  assert.equal(validStagingUrl(url), true);
}
for (const url of [
  undefined, '', 'not-a-url', base.replace(ref, prod), base.replace(':5432', ':6543'),
  base.replace(pool, 'example.invalid'), base.replace('fake%40password', ''),
  base + '?host=evil.example', base + '?sslmode=disable', base + '?sslmode=require&sslmode=require',
  base + '\nPOSTGRES_URL=unexpected', base + '#fragment', base.replace('/postgres', '/other'),
  `postgresql://postgres:fixture@db.${prod}.supabase.co:5432/postgres`,
  base.replace('postgresql:', 'https:'), base.replace(pool, pool + '.example.invalid'),
]) {
  assert.equal(validStagingUrl(url), false);
}
console.log('Staging URL guard: 19 assertions passed');
