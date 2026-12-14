import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from './database-types.manifest.json';

function gitBlob(path: string) {
  // Hash canonical Git text bytes so snapshots match on Windows checkouts with CRLF too.
  const data = Buffer.from(readFileSync(path, 'utf8').replace(/\r\n/g, '\n'));
  return createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
}

describe('generated database types provenance', () => {
  it('requires refreshing the schema snapshot and manifest when a migration changes', () => {
    const dir = resolve(__dirname, '../../supabase/migrations');
    const names = readdirSync(dir).filter((name) => name.endsWith('.sql')).sort();
    expect(Object.keys(manifest.migrations).sort()).toEqual(names);
    const actual = Object.fromEntries(names.map((name) => [name, gitBlob(resolve(dir, name))]));
    expect(actual).toEqual(manifest.migrations);
  });
  it('detects changes to the generated file without refreshing the manifest', () => {
    expect(gitBlob(resolve(__dirname, 'database.types.ts'))).toBe(manifest.generatedBlob);
  });
});
