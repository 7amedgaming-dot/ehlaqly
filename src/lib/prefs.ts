/**
 * Per-person app settings: look (theme, style, text size, motion), language, notifications per type,
 * sound/vibration, map radius and start screen. Kept in localStorage (read before the first paint, so
 * nothing flashes) and, when signed in, in the database (user_settings) so they follow the person.
 * The keys here must match settings_save() in supabase/migrations/20261211090000_user_settings.sql.
 */
type Theme = 'system' | 'light' | 'dark';
type Style = 'current' | 'classic' | 'simple' | 'pro' | 'glass';
export type Lang = 'ar' | 'en';
type TextSize = 'sm' | 'md' | 'lg' | 'xl';
export type Topic = 'booking' | 'move' | 'turn' | 'changes' | 'reminder' | 'offers' | 'announcements' | 'chat' | 'request' | 'payment' | 'admin_shop' | 'admin_payment' | 'chat_preview';
export type Start = 'home' | 'explore' | 'bookings';
/** How the barber desk shows itself (Ehlaqly 2.0 decisions 11, 12): 'auto' follows the shop's default. */
export type DeskView = 'auto' | 'easy' | 'full';
/** The sound new requests and notifications make (master plan R8.8): pick one, or turn sound off. */
export type Tone = 'bell' | 'chime' | 'beep';
const TONES: Tone[] = ['bell', 'chime', 'beep'];

export type Prefs = {
  theme: Theme;
  style: Style;
  lang: Lang;
  text: TextSize;
  motion: 'auto' | 'reduce';
  sound: boolean;
  tone: Tone;
  vibrate: boolean;
  radius: number;
  start: Start;
  notify: Partial<Record<Topic, boolean>>;
  /** The person's own order of the «المزيد» list (section keys, first = top); empty = the default order. */
  more: string[];
  /** Sections the person pinned to the desk's bottom bar (at most 4, before «المزيد»); empty = the plan's default bar. */
  bar: string[];
  /** Simple or full desk; display only (roles and plans decide what may open). */
  desk: DeskView;
};

export const DEFAULT_PREFS: Prefs = {
  // Light Liquid Glass for new profiles. Explicit choices keep priority.
  theme: 'light', style: 'glass', lang: 'ar', text: 'md', motion: 'auto',
  sound: true, tone: 'bell', vibrate: true, radius: 5, start: 'home', notify: {}, more: [], bar: [], desk: 'auto',
};

const PREFS_KEY = 'ehlaqly:prefs';
export const RADII = [1, 3, 5, 10];   // Location 2.0: the steps of the nearby search (shops_search snaps to these); 20 removed by the owner 2026-12-11
export const TOPICS: Topic[] = ['booking', 'move', 'turn', 'changes', 'reminder', 'offers', 'announcements', 'chat', 'request', 'payment', 'admin_shop', 'admin_payment', 'chat_preview'];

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
    style: pick(x.style, ['current', 'classic', 'simple', 'pro', 'glass'] as const, d.style),
    lang: pick(x.lang, ['ar', 'en'] as const, d.lang),
    text: pick(x.text, ['sm', 'md', 'lg', 'xl'] as const, d.text),
    motion: pick(x.motion, ['auto', 'reduce'] as const, d.motion),
    sound: typeof x.sound === 'boolean' ? x.sound : d.sound,
    tone: pick(x.tone, TONES, d.tone),
    vibrate: typeof x.vibrate === 'boolean' ? x.vibrate : d.vibrate,
    radius: RADII.includes(Number(x.radius)) ? Number(x.radius) : d.radius,
    start: pick(x.start, ['home', 'explore', 'bookings'] as const, d.start),
    notify,
    more: cleanOrder(x.more),
    bar: cleanOrder(x.bar).slice(0, 4),
    desk: pick(x.desk, ['auto', 'easy', 'full'] as const, d.desk),
  };
}

/** A stored «المزيد» order → short unique section keys only (at most 40). */
function cleanOrder(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const k of v) if (typeof k === 'string' && /^[a-z_]{1,24}$/.test(k) && !out.includes(k) && out.length < 40) out.push(k);
  return out;
}

/**
 * Every visit writes the settings back, so before 2026-12-20 the old default (light + «احترافي») was saved for people who
 * never picked it. A copy without this mark holding exactly that pair is the old default, not a choice.
 */
const LOOK = 2;
function dropOldDefault(raw: unknown): unknown {
  const x = raw as { look?: unknown; style?: unknown; theme?: unknown } | null;
  return x && x.look !== LOOK && x.style === 'pro' && x.theme === 'light' ? { ...x, style: undefined, theme: undefined } : raw;
}

export function readPrefs(): Prefs {
  try { return cleanPrefs(dropOldDefault(JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'))); } catch { return { ...DEFAULT_PREFS }; }
}

export function writePrefs(p: Prefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...p, look: LOOK })); } catch { /* storage unavailable */ }
}

/**
 * «طريقة العرض» on a computer: the full desktop page, or the app inside a phone-sized frame (/phone).
 * Kept on this device only (a phone never needs it), so it is not part of Prefs nor saved on the account.
 */
export type View = 'desktop' | 'mobile';
const VIEW_KEY = 'ehlaqly:view';
export const PHONE_FRAME = '/phone';
export function readView(): View {
  try { return localStorage.getItem(VIEW_KEY) === 'mobile' ? 'mobile' : 'desktop'; } catch { return 'desktop'; }
}
export function writeView(v: View) {
  try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage unavailable */ }
}
/** Inside the /phone frame? */
export const inPhoneFrame = () => typeof window !== 'undefined' && window.top !== window.self;

/** Is this notification type on? (default on) */
export const notifyOn = (p: Prefs, t: Topic) => p.notify[t] !== false;

const BG = { light: '#F5F1EA', dark: '#14120F' };

/** Smooth scrolling, or a plain jump when the device or the app setting asks for less motion (CSS cannot stop a scroll started here). */
export const scrollMotion = (): ScrollBehavior =>
  document.documentElement.dataset.motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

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
  const bg = p.style === 'glass' ? (dark ? '#080E1A' : '#F0F5FD')
    : p.style === 'pro' ? (dark ? '#0E1116' : '#F4F5F7') : dark ? BG.dark : BG.light;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', bg));
}

/**
 * The same as applyPrefs, as a tiny inline script for <head>: runs before the first paint so the
 * page never flashes the wrong theme, style or direction.
 */
export const PREFS_BOOT = `(function(){try{var p=JSON.parse(localStorage.getItem('${PREFS_KEY}')||'{}'),h=document.documentElement;
if(p.look!==${LOOK}&&p.style==='pro'&&p.theme==='light')p.style='';
if(p.theme==='system')h.removeAttribute('data-theme');else h.setAttribute('data-theme',p.theme==='dark'?'dark':'light');
h.setAttribute('data-style',['current','classic','simple','pro','glass'].indexOf(p.style)>=0?p.style:'${DEFAULT_PREFS.style}');
h.setAttribute('data-text',['sm','lg','xl'].indexOf(p.text)>=0?p.text:'md');
h.setAttribute('data-motion',p.motion==='reduce'?'reduce':'auto');
if(p.lang==='en'){h.lang='en';h.dir='ltr';}
var a=JSON.parse(localStorage.getItem('ehlaqly:appearance')||'null');
if(a&&['system','light','dark'].indexOf(a.theme)>=0&&['current','classic','simple','pro','glass'].indexOf(a.style)>=0){
if(a.theme==='system')h.removeAttribute('data-theme');else h.setAttribute('data-theme',a.theme);h.setAttribute('data-style',a.style);}
}catch(e){}
try{var l=location;if(localStorage.getItem('${VIEW_KEY}')==='mobile'&&window.top===window.self&&innerWidth>=768&&l.pathname.indexOf('${PHONE_FRAME}')!==0)l.replace('${PHONE_FRAME}?u='+encodeURIComponent(l.pathname+l.search+l.hash));}catch(e){}})();`;
