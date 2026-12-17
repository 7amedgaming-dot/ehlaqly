/** Landing 3.0 (LP3-01): anonymous CTA click counts. Only the CTA kind and page section leave the browser. */
export const LP_KINDS = ['register', 'book', 'install', 'marketing_whatsapp', 'plans_open', 'demo_open'] as const;
export type LpKind = typeof LP_KINDS[number];
const LP_SECTIONS = new Set(['nav', 'hero', 'audience', 'journey', 'demo', 'marketing', 'download']);
export const lpSectionOk = (s: unknown): s is string => typeof s === 'string' && LP_SECTIONS.has(s);
export const lpKindOk = (k: unknown): k is LpKind => (LP_KINDS as readonly unknown[]).includes(k);

/** Delegated click handler for the landing root: counts any element marked data-lp="kind:section". */
export function lpClick(e: { target: EventTarget | null }) {
  // only a press on a link or button counts, also inside a marked group (e.g. the install buttons)
  const el = e.target instanceof Element ? e.target.closest('a,button')?.closest('[data-lp]') : null;
  const [kind, section] = (el?.getAttribute('data-lp') ?? '').split(':');
  if (!lpKindOk(kind) || !lpSectionOk(section) || typeof navigator === 'undefined' || !navigator.sendBeacon) return;
  navigator.sendBeacon('/api/lp', JSON.stringify({ kind, section }));
}
