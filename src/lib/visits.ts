import { cairoToday } from './admin-period';

/** V4 3.2: anonymous visit counts. Only the kind of device, the kind of source and «first today» leave the browser. */
export const VISIT_DEVICES = ['app', 'android', 'iphone', 'computer'] as const;
export const VISIT_SOURCES = ['direct', 'google', 'facebook', 'instagram', 'tiktok', 'whatsapp', 'youtube', 'other'] as const;
export type VisitDevice = typeof VISIT_DEVICES[number];
export type VisitSource = typeof VISIT_SOURCES[number];
export type Visit = { device: VisitDevice; source: VisitSource; first: boolean };

export const visitOk = (b: unknown): b is Visit => {
  const v = b as Partial<Record<keyof Visit, unknown>> | null;
  return !!v && (VISIT_DEVICES as readonly unknown[]).includes(v.device) && (VISIT_SOURCES as readonly unknown[]).includes(v.source) && typeof v.first === 'boolean';
};
/** Search engines, link previews and speed tests also run the page's code: not visitors. */
export const isBot = (ua: string | null) => !ua || /bot\b|crawl|spider|slurp|facebookexternalhit|headless|lighthouse|pagespeed/i.test(ua);

const TAGS: Record<string, VisitSource> = { fb: 'facebook', facebook: 'facebook', ig: 'instagram', instagram: 'instagram', google: 'google', tiktok: 'tiktok', whatsapp: 'whatsapp', wa: 'whatsapp', youtube: 'youtube', yt: 'youtube' };
const HOSTS: [RegExp, VisitSource][] = [
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$|^com\.facebook\./, 'facebook'], [/(^|\.)instagram\.com$|^com\.instagram\./, 'instagram'],
  [/(^|\.)tiktok\.com$/, 'tiktok'], [/(^|\.)(whatsapp\.com|wa\.me)$|^com\.whatsapp/, 'whatsapp'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'], [/(^|\.)google\.[a-z.]{2,6}$|^com\.google\.android\.googlequicksearchbox$/, 'google']];
/** The link's utm_source first, then the page the visitor came from. Our own pages and sign-in returns are «direct». */
export function visitSource(search: string, referrer: string, ownHost: string): VisitSource {
  const tag = new URLSearchParams(search).get('utm_source')?.toLowerCase();
  if (tag) return Object.hasOwn(TAGS, tag) ? TAGS[tag] : 'other';
  let host = '';
  try { host = new URL(referrer).hostname; } catch { return 'direct'; }
  if (!host || host === ownHost || host === 'accounts.google.com' || host === 'com.ehlaqly.app') return 'direct';
  return HOSTS.find(([re]) => re.test(host))?.[1] ?? 'other';
}

const IDLE_MS = 30 * 60_000;
/** `last` is what this device kept: «Cairo day|time last seen». Null = the same visit still goes on. */
export function nextVisit(last: string | null, now: number): { first: boolean } | null {
  const [day, seen] = (last ?? '').split('|');
  const first = day !== cairoToday(new Date(now));
  const idle = now - Number(seen);
  return first || !(idle >= 0 && idle < IDLE_MS) ? { first } : null;
}

const KEY = 'ehlaqly:visit';
/** Counts on opening the site and on coming back to it. The admin's own screens are left out. Returns the clean-up. */
export function watchVisits(device: VisitDevice): () => void {
  let source = visitSource(location.search, document.referrer, location.hostname);
  let open = false;   // this page was really looked at: a page opened in the background must not hide the visit that follows
  const seen = () => {
    if (location.pathname.startsWith('/admin')) return;
    try {
      const now = Date.now(), last = localStorage.getItem(KEY);
      if (document.visibilityState !== 'visible') {
        if (open && last) localStorage.setItem(KEY, `${last.split('|')[0]}|${now}`);   // the day stays: a new day counts when they come back
        return;
      }
      const visit = nextVisit(last, now);
      localStorage.setItem(KEY, `${cairoToday(new Date(now))}|${now}`);
      open = true;
      if (visit) navigator.sendBeacon?.('/api/visit', JSON.stringify({ device, source, ...visit } satisfies Visit));
      source = 'direct';   // coming back later to the same open page is not a new click on that link
    } catch { /* storage blocked: not counted, rather than counted on every page */ }
  };
  seen();
  document.addEventListener('visibilitychange', seen);
  return () => document.removeEventListener('visibilitychange', seen);
}
