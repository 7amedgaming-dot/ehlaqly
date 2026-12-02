import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { EN } from './i18n-en';

/** Every Arabic text a screen shows has an English line in i18n-en.ts (master plan R3.5). */
const SRC = path.resolve(__dirname, '..');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return files(p);
  return /\.(ts|tsx)$/.test(e.name) && !e.name.includes('.test.') ? [p] : [];
});
const AR = /[؀-ۿ]/;
const isClient = (src: string) => /^\s*['"]use client['"]/.test(src);

describe('English coverage', () => {
  it('has English for every Arabic string passed to t() / tr()', () => {
    const missing: string[] = [];
    for (const f of files(SRC)) {
      if (f.endsWith(path.join('lib', 'i18n.ts'))) continue;   // its doc comment shows t('النص بالعربي')
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\btr?\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        const ar = m[1].replace(/\\'/g, "'").replace(/\\n/g, '\n');
        if (AR.test(ar) && !(ar in EN)) missing.push(`${path.relative(SRC, f)}: ${ar}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('shows no Arabic JSX text outside t() in client screens', () => {
    const raw: string[] = [];
    for (const f of files(SRC).filter((x) => x.endsWith('.tsx'))) {
      const src = fs.readFileSync(f, 'utf8');
      if (!isClient(src)) continue;   // server pages (terms, privacy, SEO pages) are Arabic only
      const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (n: ts.Node) => {
        if (ts.isJsxText(n) && AR.test(n.text)) raw.push(`${path.relative(SRC, f)}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1} ${n.text.trim().slice(0, 40)}`);
        if (ts.isJsxAttribute(n) && n.initializer && ts.isStringLiteral(n.initializer) && AR.test(n.initializer.text)
          && ['placeholder', 'title', 'aria-label', 'alt', 'label'].includes(n.name.getText(sf))) {
          raw.push(`${path.relative(SRC, f)}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1} ${n.name.getText(sf)}="${n.initializer.text.slice(0, 40)}"`);
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    expect(raw).toEqual([]);
  });
});
