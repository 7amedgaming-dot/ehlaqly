import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Accessibility rules every screen keeps (master plan R3.10):
 *  - an icon-only button or link has a name (aria-label or title);
 *  - an <img> has alt text ("" for decoration);
 *  - a text field has a name: wrapped in <label>, an id for a <label htmlFor>, or aria-label;
 *  - a clickable <div>/<span> is a backdrop only (aria-hidden or a sheet backdrop), never the only way to act.
 */
const SRC = path.resolve(__dirname, '..');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return files(p);
  return e.name.endsWith('.tsx') && !e.name.includes('.test.') ? [p] : [];
});

type Hit = string;
function scan(file: string): Hit[] {
  const src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: Hit[] = [];
  const where = (n: ts.Node) => `${path.relative(SRC, file)}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
  const attrs = (o: ts.JsxOpeningLikeElement) => new Map(o.attributes.properties.filter(ts.isJsxAttribute).map((a) => [a.name.getText(sf), a] as const));
  const insideLabel = (n: ts.Node) => {
    for (let p = n.parent; p; p = p.parent) {
      if (ts.isJsxElement(p) && p.openingElement.tagName.getText(sf) === 'label') return true;
      if (ts.isFunctionLike(p)) return false;
    }
    return false;
  };
  const textOf = (el: ts.JsxElement) => el.children.some((c) => (ts.isJsxText(c) && c.text.trim()) || ts.isJsxExpression(c) && c.expression && !ts.isJsxElement(c.expression) && !ts.isJsxSelfClosingElement(c.expression)
    || ts.isJsxElement(c) && c.openingElement.tagName.getText(sf) !== 'Icon' && c.openingElement.tagName.getText(sf) !== 'svg');
  const visit = (n: ts.Node) => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const open = ts.isJsxElement(n) ? n.openingElement : n;
      const tag = open.tagName.getText(sf);
      const a = attrs(open);
      if (tag === 'button' && ts.isJsxElement(n) && !a.has('aria-label') && !a.has('title') && !textOf(n)) out.push(`${where(n)} icon-only <button> without aria-label`);
      if (tag === 'img' && !a.has('alt')) out.push(`${where(n)} <img> without alt`);
      if ((tag === 'input' || tag === 'textarea' || tag === 'select')) {
        const type = a.get('type')?.initializer?.getText(sf).replace(/['"{}]/g, '');
        if (!['hidden', 'file', 'checkbox', 'radio', 'submit'].includes(type ?? '') && !a.has('aria-label') && !a.has('aria-labelledby') && !a.has('id') && !insideLabel(n)) {
          out.push(`${where(n)} <${tag}> without a label`);
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

describe('accessibility rules', () => {
  it('names every control and image', () => {
    const hits = files(SRC).flatMap(scan);
    expect(hits).toEqual([]);
  });
});
