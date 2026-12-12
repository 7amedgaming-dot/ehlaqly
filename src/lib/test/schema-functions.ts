/** Reads the public schema's functions (name → argument overloads) out of the generated `database.types.ts`. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

export const TYPES = join(process.cwd(), 'src/lib/database.types.ts');

export type Sig = { keys: Set<string>; required: Set<string> };

/** Function name → its Args overloads, read from the generated file. */
export function schemaFunctions(): Map<string, Sig[]> {
  const sf = ts.createSourceFile(TYPES, readFileSync(TYPES, 'utf8'), ts.ScriptTarget.Latest, true);
  const out = new Map<string, Sig[]>();
  const visit = (n: ts.Node) => {
    if (ts.isPropertySignature(n) && n.name.getText(sf) === 'Functions' && n.type && ts.isTypeLiteralNode(n.type)) {
      const schema = n.parent.parent;   // public: { … Functions … }
      if (!ts.isPropertySignature(schema) || schema.name.getText(sf) !== 'public') return;
      for (const fn of n.type.members) {
        if (!ts.isPropertySignature(fn) || !fn.type) continue;
        // one signature, or overloads written as a union of { Args; Returns }
        const shapes = ts.isUnionTypeNode(fn.type) ? fn.type.types.filter(ts.isTypeLiteralNode) : ts.isTypeLiteralNode(fn.type) ? [fn.type] : [];
        const variants = shapes.flatMap((shape) => {
          const args = shape.members.find((m) => ts.isPropertySignature(m) && m.name.getText(sf) === 'Args') as ts.PropertySignature | undefined;
          return args?.type && ts.isUnionTypeNode(args.type) ? [...args.type.types] : args?.type ? [args.type] : [];
        });
        const sigs: Sig[] = [];
        for (const v of variants) {
          const sig: Sig = { keys: new Set(), required: new Set() };
          if (ts.isTypeLiteralNode(v)) for (const m of v.members) {
            if (!ts.isPropertySignature(m)) continue;
            const k = m.name.getText(sf).replace(/^"|"$/g, '');
            sig.keys.add(k);
            if (!m.questionToken) sig.required.add(k);
          }
          sigs.push(sig);   // `never` (no arguments) gives an empty signature
        }
        out.set(fn.name.getText(sf).replace(/^"|"$/g, ''), sigs.length ? sigs : [{ keys: new Set(), required: new Set() }]);
      }
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

