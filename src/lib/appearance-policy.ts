import type { Prefs } from './prefs';

export const APPEARANCE_FLAG = 'central_appearance';
export type Appearance = Pick<Prefs, 'theme' | 'style'>;
export function readAppearance(value: unknown): Appearance | null {
  if (!value || typeof value !== 'object') return null;
  const flag = value as { on?: unknown; message?: unknown };
  if (flag.on !== true || typeof flag.message !== 'string') return null;
  try {
    const p = JSON.parse(flag.message) as Appearance;
    if (!p || !['system', 'light', 'dark'].includes(p.theme) ||
      !['current', 'classic', 'simple', 'pro', 'glass'].includes(p.style)) return null;
    return { theme: p.theme, style: p.style };
  } catch { return null; }
}
export const effectiveAppearance = (personal: Prefs, policy: Appearance | null): Prefs =>
  policy ? { ...personal, ...policy } : personal;

export const APPEARANCE_CACHE = 'ehlaqly:appearance';
export function cachedAppearance(): Appearance | null {
  try { return readAppearance({ on: true, message: localStorage.getItem(APPEARANCE_CACHE) }); } catch { return null; }
}
export function cacheAppearance(policy: Appearance | null) {
  try { if (policy) localStorage.setItem(APPEARANCE_CACHE, JSON.stringify(policy)); else localStorage.removeItem(APPEARANCE_CACHE); } catch { /* storage unavailable */ }
}
