/**
 * Meta (Facebook / Instagram) Pixel: ads measurement only. Loaded only when NEXT_PUBLIC_META_PIXEL_ID is
 * set (a public id, not a secret). Events carry no name, phone or e-mail: only the fixed fields below.
 * Each event has an eventID so a later Conversions API (server) copy is counted once by Meta.
 */
type Fbq = (...args: unknown[]) => void;
type Params = { role?: 'customer' | 'barber'; method?: 'phone' | 'email' | 'social'; people?: number; when?: 'now' | 'later' };

const sent = new Set<string>();

export const pixelId = () => (process.env.NEXT_PUBLIC_META_PIXEL_ID ?? '').trim();

/** Pages whose address holds a secret (a share token, a sign-in code): no PageView sent to Meta. */
export const privatePath = (path: string) => /^\/(share|auth)(\/|$)/.test(path);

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
  try { f(event === 'Login' ? 'trackCustom' : 'track', event, data, { eventID }); } catch { /* ads blocked: never breaks the app */ }
}

export const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}.${Math.random()}`);
