import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Refactor PR 8: `session.tsx` and the prefs provider used to import each other. The context and its hooks
 * now live in `prefs-context.tsx`, which imports neither, and every screen reads them from there.
 */
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const imports = (src: string) => [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

describe('prefs context imports', () => {
  it('prefs-context imports neither the session nor the provider', () => {
    const deps = imports(read('lib/prefs-context.tsx'));
    expect(deps.some((d) => /session|PrefsProvider/.test(d))).toBe(false);
  });

  it('session.tsx does not import the provider', () => {
    expect(imports(read('lib/session.tsx')).some((d) => d.includes('PrefsProvider'))).toBe(false);
  });

  // global-not-found.tsx draws its own <html>, without layout.tsx, so it is the second root
  it('only the two root documents import the provider component', () => {
    const users = files(root)
      .filter((f) => imports(fs.readFileSync(f, 'utf8')).some((d) => /(^|\/)PrefsProvider$/.test(d)))
      .map((f) => path.relative(root, f).replace(/\\/g, '/'));
    expect(users).toEqual(['app/global-not-found.tsx', 'app/layout.tsx']);
  });
});
