/**
 * Is the location ready on this device? Two switches: the permission, and the device's location service (GPS).
 * - Our Android and iPhone apps answer exactly, through the native plugin `EhlaqlyLocation`, and can open the settings.
 * - A browser only knows the permission. That the service is off shows up when a reading fails (`failedBy`), and a page
 *   can't open the device settings: the screen says where the switch is instead.
 * - An app build from before the plugin knows neither: a reading that worked before counts as permission.
 */
import { locate, type Geo, type GpsFail, type GpsResult } from './location';
import { nativeApp } from './native';

export type Permission = 'granted' | 'prompt' | 'denied' | 'unknown';
/** gps: null = this device can't tell. */
export type LocationStatus = { permission: Permission; gps: boolean | null };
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

const worked = () => { try { return localStorage.getItem(WORKED_KEY) === '1'; } catch { return false; } };
const setWorked = (yes: boolean) => {
  try { if (yes) localStorage.setItem(WORKED_KEY, '1'); else localStorage.removeItem(WORKED_KEY); } catch { /* storage unavailable */ }
};

const webPermission = async () => {
  if (nativeApp() || !navigator.permissions) return null;   // an old app build: the web view's answer is not the phone's
  return navigator.permissions.query({ name: 'geolocation' }).catch(() => null);
};

export async function readStatus(): Promise<LocationStatus> {
  const native = nativeLocation();
  if (native) {
    try { const s = await native.status(); return { permission: s.permission, gps: s.services }; } catch { /* as a browser */ }
  }
  const p = await webPermission();
  return { permission: p?.state ?? (worked() ? 'granted' : 'unknown'), gps: null };
}

/** What to ask for first. An iPhone with the service off also calls the permission denied, so the service comes first there. */
export function blockedBy(s: LocationStatus): Blocked | null {
  if (s.gps === false && s.permission !== 'prompt' && s.permission !== 'unknown') return 'gps';
  return s.permission === 'granted' ? null : 'permission';
}

/** Why a reading failed: one of the two switches, or just a weak signal (null). */
export function failedBy(reason: GpsFail, after: LocationStatus, device: LocationDevice, online: boolean): Blocked | null {
  const blocked = blockedBy(after);
  if (blocked) return blocked;
  if (after.gps !== null) return null;   // the app is sure both switches are on
  if (reason === 'denied') return 'gps';   // allowed for the page, refused by the device
  return reason === 'unavailable' && online && device !== 'desktop' ? 'gps' : null;
}

export function locationDevice(ua = navigator.userAgent, touch = navigator.maxTouchPoints): LocationDevice {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'ios';
  if (/Android/.test(ua)) return nativeApp() || window.matchMedia('(display-mode: standalone)').matches ? 'android-app' : 'android';
  return 'desktop';
}

/** The iPhone app reads the place itself; everywhere else the web view or browser does. */
const deviceGeo = (): Geo | undefined => {
  const read = nativeLocation()?.position;
  if (!read) return navigator.geolocation;
  return { getCurrentPosition: (ok, fail) => {
    read().then((p) => ok({ coords: { latitude: p.lat, longitude: p.lng, accuracy: p.accuracy } } as GeolocationPosition),
      () => fail?.({ code: 2 } as GeolocationPositionError));
  } };
};

export type Found = Extract<GpsResult, { ok: true }> | { ok: false; reason: GpsFail; blocked: Blocked | null; status: LocationStatus };

async function settle(r: GpsResult): Promise<Found> {
  if (r.ok) { setWorked(true); return r; }
  if (r.reason === 'denied') setWorked(false);
  const status = await readStatus();
  return { ok: false, reason: r.reason, status, blocked: failedBy(r.reason, status, locationDevice(), navigator.onLine) };
}

/** One quiet reading, only for a device that already allows it. */
export const readPlace = async (): Promise<Found> => settle(await locate(deviceGeo()));

/** The person asked for their place: the system question if needed, then a reading, then an easier one if the signal is weak. */
export async function findPlace(onLocating: () => void): Promise<Found> {
  const native = nativeLocation();
  if (native) {
    let s = await native.status();
    if (s.permission === 'prompt') s = await native.request();
    const status: LocationStatus = { permission: s.permission, gps: s.services };
    // asked and still no answer: an iPhone doesn't ask while its service is off
    const blocked = status.permission === 'prompt' && status.gps === false ? 'gps' : blockedBy(status);
    if (blocked) return { ok: false, reason: blocked === 'gps' ? 'unavailable' : 'denied', blocked, status };
    onLocating();
  } else {
    const p = await webPermission();
    if (p?.state === 'prompt') p.addEventListener('change', () => { if (p.state === 'granted') onLocating(); }, { once: true });
    else onLocating();
  }
  const r = await locate(deviceGeo());
  if (r.ok || (r.reason !== 'timeout' && r.reason !== 'low_accuracy')) return settle(r);
  onLocating();
  // indoors the satellites may never answer: the network's reading is enough to sort shops
  return settle(await locate(deviceGeo(), 8000, { highAccuracy: false, maximumAge: 300_000 }));
}

/** Runs `cb` when the page's permission changes under it (site settings). */
export function watchPermission(cb: () => void): () => void {
  let status: PermissionStatus | null = null;
  let stopped = false;
  void webPermission().then((p) => { if (p && !stopped) { status = p; p.addEventListener('change', cb); } });
  return () => { stopped = true; status?.removeEventListener('change', cb); };
}
