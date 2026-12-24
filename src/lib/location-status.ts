/**
 * The one place that knows the state of the location on this device. Three separate things, never guessed from each other:
 * the permission, the device's location service (GPS), and a reading of the coordinates (it can fail with both switches on).
 * - Our Android and iPhone apps answer exactly, through the native plugin `EhlaqlyLocation`, and can open the settings.
 * - A browser only knows the permission. That the service is off shows up when the device refuses an allowed page (`failedBy`),
 *   and a page can't open the device settings: the screen says where the switch is instead.
 * - WebKit (every iPhone browser, the home-screen app, Safari on a Mac) says «prompt» on every page load until that load
 *   reads the place, even when it is allowed (WebKit bugs 258726, 275479). There, and in an app build from before the
 *   plugin, a reading that worked before counts as permission, until a reading is refused.
 */
import { locate, type Geo, type GpsFail, type GpsResult } from './location';
import { nativeApp } from './native';

export type Permission = 'granted' | 'prompt' | 'denied' | 'unknown';
/**
 * permission: 'unknown' = the check itself failed; that is not a refusal, so nothing is asked.
 * gps: null = this device can't tell.
 * sure: false = the permission is remembered, not confirmed: a reading may bring up the system's own question.
 */
export type LocationStatus = { permission: Permission; gps: boolean | null; sure: boolean };
export type Blocked = 'permission' | 'gps';
export type LocationDevice = 'android-app' | 'android' | 'ios' | 'desktop';

type NativeStatus = { permission: Permission; services: boolean };
type NativeLocation = {
  status: () => Promise<NativeStatus>;
  /** Shows the system question (if it still can) and answers with the new status. */
  request: () => Promise<NativeStatus>;
  openLocationSettings: () => Promise<void>;
  openAppSettings: () => Promise<void>;
  /** iPhone only: a reading without the web view's own second question. */
  position?: () => Promise<{ lat: number; lng: number; accuracy: number }>;
};

const WORKED_KEY = 'ehlaqly:location-worked';

export const nativeLocation = (): NativeLocation | null => (typeof window === 'undefined' ? null
  : (window as unknown as { Capacitor?: { Plugins?: { EhlaqlyLocation?: NativeLocation } } }).Capacitor?.Plugins?.EhlaqlyLocation ?? null);

const READ_KEY = 'ehlaqly:location-read-at';
const QUIET_EVERY_MS = 24 * 60 * 60 * 1000;
const STATUS_TIMEOUT_MS = 4000;

/** The saved GPS place (src/lib/session.tsx): it proves a reading worked, also for people from before WORKED_KEY. */
const savedGps = (): { at?: number } | null => {
  try {
    const s = JSON.parse(localStorage.getItem('ehlaqly:app') ?? 'null');
    return s?.locationSet && s.location?.source === 'gps' ? s.location : null;
  } catch { return null; }
};
/** '1' = the last answer was a place, '0' = it was a refusal. */
const worked = () => { try { const w = localStorage.getItem(WORKED_KEY); return w ? w === '1' : !!savedGps(); } catch { return false; } };
const setWorked = (yes: boolean) => { try { localStorage.setItem(WORKED_KEY, yes ? '1' : '0'); } catch { /* storage unavailable */ } };
let readHere = false;   // this page load got a place: reading again asks nothing

const webkit = (ua = navigator.userAgent) => /iPhone|iPad|iPod/.test(ua) || (/AppleWebKit/.test(ua) && !/Chrome|Chromium|Android/.test(ua));

const webPermission = async () => {
  if (nativeApp() || !navigator.permissions) return null;   // an old app build: the web view's answer is not the phone's
  return navigator.permissions.query({ name: 'geolocation' }).catch(() => null);
};

export async function readStatus(): Promise<LocationStatus> {
  const native = nativeLocation();
  if (native) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const s = await Promise.race([native.status(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('timeout')), STATUS_TIMEOUT_MS); })]);
      return { permission: s.permission, gps: s.services, sure: true };
    } catch { return { permission: 'unknown', gps: null, sure: false }; } finally { clearTimeout(timer); }
  }
  const state = (await webPermission())?.state;
  if (state && (state !== 'prompt' || !webkit())) return { permission: state, gps: null, sure: true };
  return worked() ? { permission: 'granted', gps: null, sure: readHere || !webkit() } : { permission: 'prompt', gps: null, sure: false };
}

/**
 * May the place be refreshed without a tap? Always when the permission is confirmed. When it is only remembered, Safari may
 * show its own question, so at most once a day while there is a saved place to use.
 */
export function mayReadQuietly(s: LocationStatus, saved: boolean, now = Date.now()): boolean {
  if (s.permission !== 'granted' || s.gps === false) return false;
  if (s.sure || !saved) return true;
  let last = 0;
  try { last = Number(localStorage.getItem(READ_KEY)) || savedGps()?.at || 0; } catch { /* storage unavailable */ }
  return now - last > QUIET_EVERY_MS;
}

/** What to ask for first; a failed check asks for nothing. An iPhone with the service off also calls the permission denied, so the service comes first there. */
export function blockedBy(s: LocationStatus): Blocked | null {
  if (s.permission === 'unknown') return null;
  if (s.gps === false && s.permission !== 'prompt') return 'gps';
  return s.permission === 'granted' ? null : 'permission';
}

/** Why a reading failed: one of the two switches, or something else (null): a weak signal, no internet, a slow GPS. */
export function failedBy(reason: GpsFail, after: LocationStatus): Blocked | null {
  const blocked = blockedBy(after);
  if (blocked) return blocked;
  if (after.gps !== null) return null;   // the app is sure both switches are on
  return reason === 'denied' && after.permission === 'granted' ? 'gps' : null;   // allowed for the page, refused by the device
}

export function locationDevice(ua = navigator.userAgent, touch = navigator.maxTouchPoints): LocationDevice {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'ios';
  if (/Android/.test(ua)) return nativeApp() || window.matchMedia('(display-mode: standalone)').matches ? 'android-app' : 'android';
  return 'desktop';
}

/** The iPhone app reads the place itself; everywhere else the web view or browser does. */
const deviceGeo = (): Geo | undefined => {
  const position = nativeLocation()?.position;
  if (!position) return navigator.geolocation;
  return { getCurrentPosition: (ok, fail) => {
    position().then((p) => ok({ coords: { latitude: p.lat, longitude: p.lng, accuracy: p.accuracy } } as GeolocationPosition),
      () => fail?.({ code: 2 } as GeolocationPositionError));
  } };
};

export type Found = Extract<GpsResult, { ok: true }> | { ok: false; reason: GpsFail; blocked: Blocked | null; status: LocationStatus };

async function settle(r: GpsResult): Promise<Found> {
  if (r.ok) { setWorked(true); readHere = true; return r; }
  if (r.reason === 'denied') { setWorked(false); readHere = false; }
  const status = await readStatus();
  if (r.reason === 'denied' && status.permission === 'prompt' && !status.sure) status.permission = 'denied';   // the reading knows better
  return { ok: false, reason: r.reason, status, blocked: failedBy(r.reason, status) };
}

const read = (timeoutMs?: number, options?: { highAccuracy?: boolean; maximumAge?: number }) => {
  try { localStorage.setItem(READ_KEY, String(Date.now())); } catch { /* storage unavailable */ }
  return locate(deviceGeo(), timeoutMs, options);
};

let quiet: Promise<Found> | null = null;
/** One quiet reading, only after `mayReadQuietly`. Callers at the same time share it. */
export const readPlace = (): Promise<Found> => (quiet ??= read().then(settle).finally(() => { quiet = null; }));

/** The person asked for their place: the system question if needed, then a reading, then an easier one if the signal is weak. */
export async function findPlace(onLocating: () => void): Promise<Found> {
  const native = nativeLocation();
  if (native) {
    let s = await native.status();
    if (s.permission === 'prompt') s = await native.request();
    const status: LocationStatus = { permission: s.permission, gps: s.services, sure: true };
    // asked and still no answer: an iPhone doesn't ask while its service is off
    const blocked = status.permission === 'prompt' && status.gps === false ? 'gps' : blockedBy(status);
    if (blocked) return { ok: false, reason: blocked === 'gps' ? 'unavailable' : 'denied', blocked, status };
    onLocating();
  } else {
    const p = await webPermission();
    if (p?.state === 'prompt') p.addEventListener('change', () => { if (p.state === 'granted') onLocating(); }, { once: true });
    else onLocating();
  }
  const r = await read();
  if (r.ok || (r.reason !== 'timeout' && r.reason !== 'low_accuracy')) return settle(r);
  onLocating();
  // indoors the satellites may never answer: the network's reading is enough to sort shops
  return settle(await read(8000, { highAccuracy: false, maximumAge: 300_000 }));
}

/** Runs `cb` when the page's permission changes under it (site settings). */
export function watchPermission(cb: () => void): () => void {
  let status: PermissionStatus | null = null;
  let stopped = false;
  void webPermission().then((p) => { if (p && !stopped) { status = p; p.addEventListener('change', cb); } });
  return () => { stopped = true; status?.removeEventListener('change', cb); };
}
