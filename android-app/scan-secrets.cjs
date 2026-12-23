// Unpacks the built .apk / .aab files and fails when one holds a server secret (L03-28). Prints the kind and the file, never the value.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const KINDS = {
  'private key': /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/]{20}/,
  'Supabase secret key': /sb_secret_[A-Za-z0-9_-]{16,}/,
  'database URL with a password': /postgres(ql)?:\/\/[^\s:/@]+:[^\s@]{4,}@/,
  'Resend key': /\bre_[A-Za-z0-9]{6,12}_[A-Za-z0-9]{16,}/,
  'Meta access token': /\bEAA[A-Za-z0-9]{60,}/,
};
const serviceRole = (jwt) => {
  try { return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).role === 'service_role'; } catch { return false; }
};
const findSecrets = (text) => [
  ...Object.keys(KINDS).filter((k) => KINDS[k].test(text)),
  ...((text.match(/eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g) ?? []).some(serviceRole) ? ['Supabase service role token'] : []),
];
module.exports = { findSecrets };

if (require.main === module) {
  const builds = process.argv.slice(2);
  if (!builds.length) throw new Error('no build given');
  let bad = 0;
  for (const build of builds) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-'));
    execFileSync('unzip', ['-qq', '-o', build, '-d', dir]);
    const files = fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile());
    // an empty or wrong unpack must not pass as clean
    if (!files.some((f) => f.endsWith('.dex')) || !files.some((f) => f.endsWith('capacitor.config.json'))) throw new Error(`${build}: not an app build`);
    for (const f of files) {
      const kinds = findSecrets(fs.readFileSync(path.join(dir, f), 'latin1'));
      if (/\.(jks|keystore|pem|p12)$|(^|[\\/])\.env/i.test(f)) kinds.push('key file');
      for (const k of kinds) { bad++; console.log(`::error::${build}: ${k} in ${f}`); }
    }
    console.log(`${build}: ${files.length} files scanned`);
  }
  if (bad) process.exit(1);
}
