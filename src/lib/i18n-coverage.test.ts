import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EN } from './i18n-en';

/** Every Arabic text a screen passes to t('…') has an English line in i18n-en.ts (master plan R3.5). */
const SRC = path.resolve(__dirname, '..');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return files(p);
  return /\.(ts|tsx)$/.test(e.name) && !e.name.includes('.test.') ? [p] : [];
});

describe('English coverage', () => {
  it('has English for every Arabic string passed to t()', () => {
    const missing: string[] = [];
    for (const f of files(SRC)) {
      if (f.endsWith(path.join('lib', 'i18n.ts'))) continue;   // its doc comment shows t('النص بالعربي')
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        const ar = m[1].replace(/\\'/g, "'");
        if (/[؀-ۿ]/.test(ar) && !(ar in EN)) missing.push(`${path.relative(SRC, f)}: ${ar}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
