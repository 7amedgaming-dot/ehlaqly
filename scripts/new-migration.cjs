/**
 * Creates an empty migration with a timestamp that sorts after every existing one.
 * Usage: node scripts/new-migration.cjs <snake_case_name>
 *   → supabase/migrations/<timestamp>_<name>.sql
 */
const fs = require('fs');
const path = require('path');
const { migrationFiles, nextStamp } = require('./migration-order.cjs');

const name = process.argv[2];
if (!name || !/^[a-z0-9_]+$/.test(name)) {
  console.error('Usage: node scripts/new-migration.cjs <snake_case_name>   (a-z, 0-9 and _ only)');
  process.exit(2);
}
const file = `${nextStamp(migrationFiles())}_${name}.sql`;
const full = path.join(__dirname, '..', 'supabase', 'migrations', file);
fs.writeFileSync(full, `-- ${name.replace(/_/g, ' ')}\n`, { flag: 'wx' });
console.log(`created supabase/migrations/${file}`);
