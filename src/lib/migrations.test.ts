/**
 * Migration file names: scripts/db-migrate.cjs applies them in name order and remembers them by name
 * (table _migrations), so names must be well formed and every timestamp must be unique.
 * Fails CI when two branches pick the same timestamp, before it reaches the database.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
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

// scripts/migration-order.cjs: the same rules CI (on pull requests) and db-migrate.cjs enforce.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const order = require('../../scripts/migration-order.cjs') as {
  outOfOrder: (existing: string[], all: string[]) => string[];
  nextStamp: (files: string[], now?: Date) => string;
};

describe('migration order', () => {
  const main = ['20261205000000_a.sql', '20261207000000_b.sql'];

  it('accepts a new migration that sorts after the latest one', () => {
    expect(order.outOfOrder(main, [...main, '20261207000001_c.sql'])).toEqual([]);
  });

  it('flags a new migration named with an earlier "current" time', () => {
    expect(order.outOfOrder(main, [...main, '20261123120000_c.sql'])).toEqual(['20261123120000_c.sql']);
  });

  it('flags a new file with the same timestamp that sorts before the latest name', () => {
    expect(order.outOfOrder(main, [...main, '20261207000000_a_fix.sql'])).toEqual(['20261207000000_a_fix.sql']);
  });

  it('picks one second after the latest file when that is later than now', () => {
    expect(order.nextStamp(main, new Date(Date.UTC(2026, 10, 23, 12, 0, 0)))).toBe('20261207000001');
  });

  it('picks the current UTC time once it is later than every file', () => {
    expect(order.nextStamp(main, new Date(Date.UTC(2027, 0, 2, 3, 4, 5)))).toBe('20270102030405');
  });

  it('rolls the seconds over correctly', () => {
    expect(order.nextStamp(['20261231235959_x.sql'], new Date(0))).toBe('20270101000000');
  });
});


describe('migration function map', () => {
  it('reports each overload and remembers dropped signatures independently', () => {
    const report = execFileSync(process.execPath, [
      path.resolve(__dirname, '../../scripts/db-map.cjs'), 'register_owner', 'shop_slots',
    ], { encoding: 'utf8' });
    expect(report).toContain('register_owner(text, text, text, text, double precision, double precision)\t');
    expect(report).toContain('register_owner(text, text, text, text, double precision, double precision, text, text[], jsonb)\t');
    expect(report).toContain('shop_slots(uuid, date)\t(dropped in ');
    expect(report).toMatch(/shop_slots\(uuid, date, integer\)\t\d/);
  });
});
