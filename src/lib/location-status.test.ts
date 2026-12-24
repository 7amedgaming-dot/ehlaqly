import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
type Lib = typeof import('./location-status');
let { blockedBy, failedBy, findPlace, locationDevice, mayReadQuietly, readPlace, readStatus } = {} as Lib;
import { EN } from './i18n-en';

type Reading = { coords: { latitude: number; longitude: number; accuracy: number } } | { code: number };
const HERE: Reading = { coords: { latitude: 30, longitude: 31, accuracy: 20 } };

/** A device: what the browser or our app says about the permission and the service, and what a reading gives. */
function device({ web, native, readings = [HERE], worked, saved, app = !!native, ua = 'Mozilla (Linux; Android 15) AppleWebKit Chrome/150' }: {
  web?: string; native?: Record<string, unknown>; readings?: Reading[]; worked?: boolean; saved?: object; app?: boolean; ua?: string;
}) {
  const store = new Map<string, string>();
  if (worked) store.set('ehlaqly:location-worked', '1');
  if (saved) store.set('ehlaqly:app', JSON.stringify({ locationSet: true, location: { source: 'gps', ...saved } }));
  const asked: PositionOptions[] = [];
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }),
    Capacitor: app ? { isNativePlatform: () => true, Plugins: native ? { EhlaqlyLocation: native } : {} } : undefined });
  vi.stubGlobal('navigator', { userAgent: ua, maxTouchPoints: 5, onLine: true,
    permissions: web ? { query: async () => ({ state: web, addEventListener: () => {} }) } : undefined,
    geolocation: { getCurrentPosition: (ok: (p: unknown) => void, fail: (e: unknown) => void, o: PositionOptions) => {
      const r = readings[Math.min(asked.length, readings.length - 1)];
      asked.push(o);
      if ('code' in r) fail(r); else ok(r);
    } } });
  return { asked, store };
}
const IPHONE = 'Mozilla/5.0 (iPhone) AppleWebKit/605 Version/18.5 Safari/604';
const DAY = 24 * 60 * 60 * 1000;
beforeEach(async () => {   // a new open of the app
  vi.unstubAllGlobals(); vi.resetModules();
  ({ blockedBy, failedBy, findPlace, locationDevice, mayReadQuietly, readPlace, readStatus } = await import('./location-status'));
});
afterEach(() => vi.unstubAllGlobals());

describe('which switch to ask for', () => {
  it('asks for the permission, then the service, then nothing', () => {
    const why = (permission: 'prompt' | 'granted' | 'denied' | 'unknown', gps: boolean | null) => blockedBy({ permission, gps, sure: true });
    expect(why('prompt', false)).toBe('permission');
    expect(why('granted', false)).toBe('gps');
    expect(why('granted', true)).toBeNull();
    expect(why('granted', null)).toBeNull();
    expect(why('unknown', null)).toBeNull();   // a failed check is not a refusal
    expect(why('denied', true)).toBe('permission');
    expect(why('denied', false)).toBe('gps');   // an iPhone calls everything denied while the service is off
  });
  it('tells a closed service from a weak signal', () => {
    const page = { permission: 'granted', gps: null, sure: true } as const;
    expect(failedBy('denied', page)).toBe('gps');
    for (const slow of ['unavailable', 'timeout', 'low_accuracy'] as const) expect(failedBy(slow, page)).toBeNull();
    expect(failedBy('unavailable', { permission: 'granted', gps: true, sure: true })).toBeNull();
    expect(failedBy('denied', { permission: 'unknown', gps: null, sure: false })).toBeNull();
  });
  it('knows the device, an iPad that says it is a Mac included', () => {
    device({});
    expect(locationDevice('Mozilla (iPhone)', 5)).toBe('ios');
    expect(locationDevice('Mozilla (Macintosh)', 5)).toBe('ios');
    expect(locationDevice('Mozilla (Macintosh)', 0)).toBe('desktop');
    expect(locationDevice('Mozilla (Linux; Android 15)', 5)).toBe('android');
    device({ app: true });
    expect(locationDevice('Mozilla (Linux; Android 15)', 5)).toBe('android-app');
  });
});

describe('reading the status', () => {
  it('our app answers for both switches; a page only for the permission', async () => {
    device({ web: 'granted' });
    expect(await readStatus()).toEqual({ permission: 'granted', gps: null, sure: true });
    device({ native: { status: async () => ({ permission: 'granted', services: false }) } });
    expect(await readStatus()).toEqual({ permission: 'granted', gps: false, sure: true });
  });
  it('an old app build is not believed when its web view says denied: a reading that worked is', async () => {
    device({ app: true, web: 'denied' });
    expect(await readStatus()).toEqual({ permission: 'prompt', gps: null, sure: false });
    device({ app: true, web: 'denied', worked: true });
    expect(await readStatus()).toEqual({ permission: 'granted', gps: null, sure: true });
  });
  it('an iPhone that says «prompt» on every load is not believed once a reading worked', async () => {
    device({ web: 'prompt', ua: IPHONE });
    expect(blockedBy(await readStatus())).toBe('permission');   // never allowed: a real question
    device({ web: 'prompt', ua: IPHONE, worked: true });
    expect(await readStatus()).toEqual({ permission: 'granted', gps: null, sure: false });
    device({ web: 'prompt', ua: IPHONE, saved: { at: 1 } });   // allowed before this version: the saved place proves it
    expect(blockedBy(await readStatus())).toBeNull();
    device({ web: 'prompt', worked: true });   // Chrome means it: the permission was taken back
    expect(blockedBy(await readStatus())).toBe('permission');
  });
  it('a check that fails or hangs is unknown, never a refusal', async () => {
    device({ native: { status: async () => { throw new Error('x'); } } });
    expect(await readStatus()).toEqual({ permission: 'unknown', gps: null, sure: false });
    vi.useFakeTimers();
    device({ native: { status: () => new Promise(() => {}) } });
    const s = readStatus();
    await vi.advanceTimersByTimeAsync(5000);
    expect((await s).permission).toBe('unknown');
    vi.useRealTimers();
  });
  it('a remembered permission is read at most once a day, and freely once this load got a place', async () => {
    const now = Date.now();
    device({ web: 'prompt', ua: IPHONE, saved: { at: now - 1000 } });
    const s = await readStatus();
    expect(mayReadQuietly(s, true, now)).toBe(false);
    expect(mayReadQuietly(s, true, now + DAY)).toBe(true);
    expect(mayReadQuietly(s, false, now)).toBe(true);   // nothing to show without it
    expect(await readPlace()).toMatchObject({ ok: true });
    expect(mayReadQuietly(await readStatus(), true)).toBe(true);
  });
  it('a slow or failed reading keeps the permission; a refusal ends it, the saved place notwithstanding', async () => {
    device({ web: 'prompt', ua: IPHONE, saved: { at: 1 }, readings: [{ code: 3 }, { code: 2 }, { code: 1 }] });
    expect(await readPlace()).toMatchObject({ ok: false, blocked: null });
    expect(await readPlace()).toMatchObject({ ok: false, blocked: null });
    expect(await readPlace()).toMatchObject({ ok: false, blocked: 'permission', status: { permission: 'denied' } });
    expect(blockedBy(await readStatus())).toBe('permission');
  });
  it('readings at the same time are one', async () => {
    const { asked } = device({ web: 'granted' });
    await Promise.all([readPlace(), readPlace()]);
    expect(asked).toHaveLength(1);
  });
});

describe('finding the place', () => {
  it('asks the phone, stops at the closed service, and never reads', async () => {
    const { asked } = device({ native: { status: async () => ({ permission: 'prompt', services: false }), request: async () => ({ permission: 'granted', services: false }) } });
    expect(await findPlace(() => {})).toMatchObject({ ok: false, blocked: 'gps' });
    expect(asked).toHaveLength(0);
  });
  it('an iPhone that cannot ask because its service is off goes to the service', async () => {
    const same = async () => ({ permission: 'prompt', services: false });
    device({ native: { status: same, request: same } });
    expect(await findPlace(() => {})).toMatchObject({ ok: false, blocked: 'gps' });
  });
  it('the iPhone app gives its own reading', async () => {
    const on = async () => ({ permission: 'granted', services: true });
    const { asked } = device({ native: { status: on, request: on, position: async () => ({ lat: 29, lng: 32, accuracy: 9 }) } });
    expect(await findPlace(() => {})).toEqual({ ok: true, lat: 29, lng: 32, accuracy: 9 });
    expect(asked).toHaveLength(0);
  });
  it('a weak signal gets a second, easier reading', async () => {
    const { asked } = device({ web: 'granted', readings: [{ code: 3 }, HERE] });
    expect(await findPlace(() => {})).toMatchObject({ ok: true, lat: 30 });
    expect(asked.map((o) => o.enableHighAccuracy)).toEqual([true, false]);
  });
  it('a refusal forgets that the location used to work', async () => {
    const { store } = device({ app: true, worked: true, readings: [{ code: 1 }] });
    expect(await findPlace(() => {})).toMatchObject({ ok: false, blocked: 'permission', status: { permission: 'denied' } });
    expect(store.get('ehlaqly:location-worked')).toBe('0');
  });
});

it('every sentence of the location sheet has its English', () => {
  const sheet = fs.readFileSync('src/components/LocationSheet.tsx', 'utf8');
  const said = [...sheet.matchAll(/'([^'\n]*[\u0600-\u06ff][^'\n]*)'/g)].map((m) => m[1]);
  expect(said.length).toBeGreaterThan(20);
  expect(said.filter((x) => !(x in EN))).toEqual([]);
});
