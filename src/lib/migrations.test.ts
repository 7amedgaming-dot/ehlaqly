/**
 * Migration file names: scripts/db-migrate.cjs applies them in name order and remembers them by name
 * (table _migrations), so names must be well formed and every timestamp must be unique.
 * Fails CI when two branches pick the same timestamp, before it reaches the database.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(__dirname, '../../supabase/migrations');
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();

/**
 * Pairs that already share a timestamp AND are already applied to the database under these exact names.
 * They must keep their names (a renamed file would be applied a second time). Never add to this list:
 * give a new migration a new timestamp instead.
 */
const KNOWN_SHARED: Record<string, string[]> = {
  '20261204000000': ['20261204000000_fixed_plan_prices.sql', '20261204000000_pos.sql'],
};

describe('migration files', () => {
  it('are named <14-digit UTC timestamp>_<snake_case>.sql', () => {
    const bad = files.filter((f) => !/^\d{14}_[a-z0-9_]+\.sql$/.test(f));
    expect(bad).toEqual([]);
  });

  it('never share a timestamp (except the known, already-applied pair)', () => {
    const byStamp = new Map<string, string[]>();
    for (const f of files) byStamp.set(f.slice(0, 14), [...(byStamp.get(f.slice(0, 14)) ?? []), f]);
    const clashes = [...byStamp.entries()]
      .filter(([stamp, names]) => names.length > 1 && !names.every((n) => KNOWN_SHARED[stamp]?.includes(n)))
      .map(([stamp, names]) => `${stamp}: ${names.join(', ')}`);
    expect(clashes, 'Give the newer migration a new timestamp (current UTC time).').toEqual([]);
  });
});
