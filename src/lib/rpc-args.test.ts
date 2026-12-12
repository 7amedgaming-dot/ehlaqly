/**
 * Every `call` / `callRpc` / `callOr('fn', { … })` in src/ names a database function that exists in the
 * generated schema (src/lib/database.types.ts) and passes only argument names that function takes, with
 * every required argument present. A renamed or misspelled `p_…` argument fails here instead of at run time.
 * Call sites that spread an object (`{ ...args }`) are checked only for the keys written out.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { call } from './sb';
import { TYPES, schemaFunctions } from './test/schema-functions';

const ROOT = process.cwd();

function sourceFiles(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sourceFiles(p, acc);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts') && p !== TYPES) acc.push(p);
  }
  return acc;
}

type Site = { where: string; fn: string; keys: string[] | null; spread: boolean };

/** call('fn', { … }) and callRpc('fn', { … }) with a literal function name. */
function callSites(): Site[] {
  const sites: Site[] = [];
  for (const file of sourceFiles(join(ROOT, 'src'))) {
    const text = readFileSync(file, 'utf8');
    if (!/\bcall(Rpc|Or)?\b/.test(text)) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && ['call', 'callRpc', 'callOr'].includes(n.expression.text)) {
        const [name, args] = n.arguments;
        if (name && ts.isStringLiteralLike(name)) {
          const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
          let keys: string[] | null = [];
          let spread = false;
          if (!args) keys = [];
          else if (ts.isObjectLiteralExpression(args)) {
            for (const p of args.properties) {
              if (ts.isSpreadAssignment(p)) spread = true;
              else if (p.name) keys.push(p.name.getText(sf).replace(/^['"]|['"]$/g, ''));
            }
          } else keys = null;   // a variable: its shape is not known here
          sites.push({ where: `${relative(ROOT, file).replace(/\\/g, '/')}:${line}`, fn: name.text, keys, spread });
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return sites;
}

describe('database function calls match the generated schema', () => {
  const fns = schemaFunctions();
  const sites = callSites();

  it('finds the schema and the call sites', () => {
    expect(fns.size).toBeGreaterThan(300);
    expect(sites.length).toBeGreaterThan(300);
  });

  it('every called function exists', () => {
    expect(sites.filter((s) => !fns.has(s.fn)).map((s) => `${s.where} ${s.fn}`)).toEqual([]);
  });

  it('every argument name is one the function takes, and required ones are passed', () => {
    const bad: string[] = [];
    for (const s of sites) {
      const sigs = fns.get(s.fn);
      if (!sigs || !s.keys) continue;
      const fits = sigs.some((sig) => s.keys!.every((k) => sig.keys.has(k)) && (s.spread || [...sig.required].every((k) => s.keys!.includes(k))));
      if (!fits) bad.push(`${s.where} ${s.fn}(${s.keys.join(', ')}${s.spread ? ', …' : ''}) — expects ${sigs.map((g) => `(${[...g.keys].map((k) => (g.required.has(k) ? k : `${k}?`)).join(', ')})`).join(' | ')}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('call() result types', () => {
  it('takes the schema return type when no type is given, and keeps a named one', () => {
    // compile-time only: tsc fails here if call() stops following the generated schema
    type Of<P> = P extends Promise<infer R> ? R : never;
    const bare = null as unknown as Of<ReturnType<typeof call<never, 'my_has_gmail'>>>;
    expectTypeOf(bare).toEqualTypeOf<boolean>();
    const named = null as unknown as Of<ReturnType<typeof call<{ ok: true }>>>;
    expectTypeOf(named).toEqualTypeOf<{ ok: true }>();
  });
});
