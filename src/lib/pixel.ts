/**
 * Meta (Facebook / Instagram) Pixel: ads measurement only. Loaded only when NEXT_PUBLIC_META_PIXEL_ID is
 * set (a public id, not a secret). Events carry no name, phone or e-mail: only the fixed fields below.
 * Each event has an eventID so a later Conversions API (server) copy is counted once by Meta.
 */
type Fbq = ((...args: unknown[]) => void) & { queue?: unknown[][]; callMethod?: (...args: unknown[]) => void; loadNow?: () => void };
type Params = { role?: 'customer' | 'barber'; method?: 'phone' | 'email' | 'social'; people?: number; when?: 'now' | 'later' };

const sent = new Set<string>();
/** Events that happened on a private page: Meta stamps the address on each one, so they wait for the next public page. */
let held: unknown[][] = [];

export const pixelId = () => (process.env.NEXT_PUBLIC_META_PIXEL_ID ?? '').trim();

/** Pages whose address holds a secret (a share token, a sign-in code): nothing is sent to Meta from them. */
export const privatePath = (path: string) => /^\/(share|auth)(\/|$)/.test(path);

/** Meta's script is ~270 KB and froze phones while the page was starting, so it waits this long after the page has loaded. */
const SETTLE_MS = 3000;

/** Meta's base code: events queue from the first moment; the script itself comes once the page has settled. */
export function installPixel(id: string) {
  const w = window as unknown as { fbq?: Fbq; _fbq?: Fbq };
  if (w.fbq) return;
  const n: Fbq = (...args) => { if (n.callMethod) n.callMethod(...args); else n.queue!.push(args); };
  let asked = false;
  Object.assign(n, {
    push: n, loaded: true, version: '2.0', queue: [],
    // Meta would otherwise send its own PageView on every history change (Back too), private pages included
    disablePushState: true,
    // and it would then drop every PageView of ours after the first
    allowDuplicatePageViews: true,
    loadNow: () => {
      if (asked) return;
      asked = true;
      const s = document.createElement('script');
      s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js';
      document.head.appendChild(s);
    },
  });
  w.fbq = n; w._fbq ??= n;
  // autoConfig off: Meta doesn't read button text / page fields on its own
  n('set', 'autoConfig', false, id);
  n('init', id);
  // Meta stamps the current address on queued events when its script starts, so never start it on a private page
  const settle = () => setTimeout(() => { if (privatePath(location.pathname)) settle(); else n.loadNow!(); }, SETTLE_MS);
  if (document.readyState === 'complete') settle(); else window.addEventListener('load', settle, { once: true });
}

function fbq(): Fbq | null {
  if (typeof window === 'undefined' || !pixelId()) return null;
  return (window as unknown as { fbq?: Fbq }).fbq ?? null;
}

/**
 * Sends one event. `key` makes it fire once (a booking id; a fresh id when nothing repeats it).
 * `Login` is not a Meta standard event, so it goes as a custom one.
 */
export function track(event: 'CompleteRegistration' | 'Login' | 'Schedule', key: string, params: Params = {}) {
  const f = fbq();
  const eventID = `${event}.${key}`;
  if (!f || sent.has(eventID)) return;
  sent.add(eventID);
  // only the allowed fields go out, whatever a caller passes
  const { role, method, people, when } = params;
  const data = Object.fromEntries(Object.entries({ role, method, people, when }).filter(([, v]) => v !== undefined));
  const args = [event === 'Login' ? 'trackCustom' : 'track', event, data, { eventID }];
  if (privatePath(location.pathname)) { held.push(args); return; }
  try { f(...args); f.loadNow?.(); } catch { /* ads blocked: never breaks the app */ }
}

/** One PageView for a public page, then whatever waited on a private one. */
export function pageView(path: string) {
  const f = fbq();
  if (!f || privatePath(path)) return;
  const waiting = held;
  held = [];
  try {
    f('track', 'PageView');
    waiting.forEach((args) => f(...args));
    if (waiting.length) f.loadNow?.();
  } catch { /* ads blocked: never breaks the app */ }
}

export const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}.${Math.random()}`);
