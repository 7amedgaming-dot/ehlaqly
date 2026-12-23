import { PLAY_URL } from './support';

/** Landing 3.0 (LP3-01): anonymous CTA click counts. Only the CTA kind and page section leave the browser. */
export const LP_KINDS = ['register', 'book', 'install', 'marketing_whatsapp', 'support_whatsapp', 'plans_open', 'demo_open',
  'play_open', 'apk_download', 'pwa_installed'] as const;
export type LpKind = typeof LP_KINDS[number];
const LP_SECTIONS = new Set(['nav', 'hero', 'audience', 'journey', 'demo', 'shops', 'marketing', 'download',
  'android', 'iphone', 'computer']);   // the last three: the device, for the install counts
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

/** Which install count a pressed link belongs to, on any page (V4 3.1). */
export function installKind(href: string | null | undefined): 'play_open' | 'apk_download' | null {
  if (!href) return null;
  if (href === PLAY_URL) return 'play_open';
  return href === '/ehlaqly.apk' ? 'apk_download' : null;
}
export function lpInstall(kind: 'play_open' | 'apk_download' | 'pwa_installed', device: 'android' | 'iphone' | 'computer') {
  if (typeof navigator === 'undefined' || !navigator.sendBeacon) return;
  navigator.sendBeacon('/api/lp', JSON.stringify({ kind, section: device }));
}

/** First landing visit with utm_* / ref tags: kept for this tab only, sent once when the person opens a shop. */
const SOURCE_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'ref'] as const;
const SOURCE_KEY = 'lp-src';
export function lpSource(search: string): Record<string, string> | null {
  const q = new URLSearchParams(search), out: Record<string, string> = {};
  for (const k of SOURCE_KEYS) { const v = q.get(k); if (v && /^[A-Za-z0-9_.-]{1,64}$/.test(v)) out[k] = v; }
  return Object.keys(out).length ? out : null;
}
export function lpSaveSource(search: string) {
  const s = lpSource(search);
  try { if (s && !sessionStorage.getItem(SOURCE_KEY)) sessionStorage.setItem(SOURCE_KEY, JSON.stringify(s)); } catch { /* storage unavailable */ }
}
export function lpTakeSource(): Record<string, string> | null {
  try { const s = sessionStorage.getItem(SOURCE_KEY); sessionStorage.removeItem(SOURCE_KEY); return s ? JSON.parse(s) : null; } catch { return null; }
}

/** Landing Web Vitals: only the metric name and its good / needs improvement / poor rating are sent. */
export const LP_METRICS = ['LCP', 'CLS', 'INP', 'FCP', 'TTFB'] as const;
export const LP_RATINGS = ['good', 'needs_improvement', 'poor'] as const;
export const lpVitalOk = (m: unknown, r: unknown) => (LP_METRICS as readonly unknown[]).includes(m) && (LP_RATINGS as readonly unknown[]).includes(r);
export function lpVital(metric: { name: string; rating: string }) {
  const rating = metric.rating.replace('-', '_');
  if (!lpVitalOk(metric.name, rating) || typeof navigator === 'undefined' || !navigator.sendBeacon) return;
  navigator.sendBeacon('/api/lp', JSON.stringify({ metric: metric.name, rating }));
}
