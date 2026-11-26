/**
 * Per-person app settings: look (theme, style, text size, motion), language, notifications per type,
 * sound/vibration, map radius and start screen. Kept in localStorage (read before the first paint, so
 * nothing flashes) and, when signed in, in the database (user_settings) so they follow the person.
 * The keys here must match settings_save() in supabase/migrations/20261211090000_user_settings.sql.
 */
export type Theme = 'system' | 'light' | 'dark';
export type Style = 'current' | 'classic' | 'simple' | 'pro';
export type Lang = 'ar' | 'en';
export type TextSize = 'sm' | 'md' | 'lg' | 'xl';
export type Topic = 'booking' | 'move' | 'turn' | 'offers' | 'chat' | 'home' | 'request' | 'payment' | 'admin_shop' | 'admin_payment';
export type Start = 'home' | 'explore' | 'bookings';

export type Prefs = {
  theme: Theme;
  style: Style;
  lang: Lang;
  text: TextSize;
  motion: 'auto' | 'reduce';
  sound: boolean;
  vibrate: boolean;
  radius: number;
  start: Start;
  notify: Partial<Record<Topic, boolean>>;
};

export const DEFAULT_PREFS: Prefs = {
  theme: 'system', style: 'current', lang: 'ar', text: 'md', motion: 'auto',
  sound: true, vibrate: true, radius: 5, start: 'home', notify: {},
};

export const PREFS_KEY = 'ehlaqly:prefs';
export const RADII = [5, 15, 30];   // the same steps as the nearby-barbers search
export const TOPICS: Topic[] = ['booking', 'move', 'turn', 'offers', 'chat', 'home', 'request', 'payment', 'admin_shop', 'admin_payment'];

const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);

/** Any stored or received object → valid settings (unknown keys and bad values dropped). */
export function cleanPrefs(raw: unknown): Prefs {
  const x = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_PREFS;
  const notify: Partial<Record<Topic, boolean>> = {};
  if (x.notify && typeof x.notify === 'object') {
    for (const t of TOPICS) { const v = (x.notify as Record<string, unknown>)[t]; if (typeof v === 'boolean') notify[t] = v; }
  }
  return {
    theme: pick(x.theme, ['system', 'light', 'dark'] as const, d.theme),
    style: pick(x.style, ['current', 'classic', 'simple', 'pro'] as const, d.style),
    lang: pick(x.lang, ['ar', 'en'] as const, d.lang),
    text: pick(x.text, ['sm', 'md', 'lg', 'xl'] as const, d.text),
    motion: pick(x.motion, ['auto', 'reduce'] as const, d.motion),
    sound: typeof x.sound === 'boolean' ? x.sound : d.sound,
    vibrate: typeof x.vibrate === 'boolean' ? x.vibrate : d.vibrate,
    radius: RADII.includes(Number(x.radius)) ? Number(x.radius) : d.radius,
    start: pick(x.start, ['home', 'explore', 'bookings'] as const, d.start),
    notify,
  };
}

export function readPrefs(): Prefs {
  try { return cleanPrefs(JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')); } catch { return { ...DEFAULT_PREFS }; }
}

export function writePrefs(p: Prefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* storage unavailable */ }
}

/** Is this notification type on? (default on) */
export const notifyOn = (p: Prefs, t: Topic) => p.notify[t] !== false;

const BG = { light: '#F5F1EA', dark: '#14120F' };

/** Puts the settings on <html> (data-theme / data-style / data-text / data-motion, lang, dir). */
export function applyPrefs(p: Prefs) {
  const h = document.documentElement;
  if (p.theme === 'system') h.removeAttribute('data-theme'); else h.setAttribute('data-theme', p.theme);
  h.setAttribute('data-style', p.style);
  h.setAttribute('data-text', p.text);
  h.setAttribute('data-motion', p.motion);
  h.lang = p.lang;
  h.dir = p.lang === 'ar' ? 'rtl' : 'ltr';
  const dark = p.theme === 'dark' || (p.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? BG.dark : BG.light));
}

/**
 * The same as applyPrefs, as a tiny inline script for <head>: runs before the first paint so the
 * page never flashes the wrong theme, style or direction.
 */
export const PREFS_BOOT = `(function(){try{var p=JSON.parse(localStorage.getItem('${PREFS_KEY}')||'{}'),h=document.documentElement;
if(p.theme==='light'||p.theme==='dark')h.setAttribute('data-theme',p.theme);
h.setAttribute('data-style',['classic','simple','pro'].indexOf(p.style)>=0?p.style:'current');
h.setAttribute('data-text',['sm','lg','xl'].indexOf(p.text)>=0?p.text:'md');
h.setAttribute('data-motion',p.motion==='reduce'?'reduce':'auto');
if(p.lang==='en'){h.lang='en';h.dir='ltr';}}catch(e){}})();`;

const NOTIFY_DISMISS_KEY = 'ehlaqly:notify-dismissed';

export function readNotifyDismissal() {
  try { return localStorage.getItem(NOTIFY_DISMISS_KEY); } catch { return null; }
}

export function writeNotifyDismissal(perm: string | null) {
  try {
    if (perm === null) localStorage.removeItem(NOTIFY_DISMISS_KEY);
    else localStorage.setItem(NOTIFY_DISMISS_KEY, perm);
  } catch { /* storage unavailable */ }
}
