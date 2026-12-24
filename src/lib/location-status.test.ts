import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blockedBy, failedBy, findPlace, locationDevice, readStatus } from './location-status';
import { EN } from './i18n-en';

type Reading = { coords: { latitude: number; longitude: number; accuracy: number } } | { code: number };
const HERE: Reading = { coords: { latitude: 30, longitude: 31, accuracy: 20 } };

/** A device: what the browser or our app says about the permission and the service, and what a reading gives. */
function device({ web, native, readings = [HERE], worked = false, app = !!native, online = true, ua = 'Android' }: {
  web?: string; native?: Record<string, unknown>; readings?: Reading[]; worked?: boolean; app?: boolean; online?: boolean; ua?: string;
}) {
  const store = new Map(worked ? [['ehlaqly:location-worked', '1']] : []);
  const asked: PositionOptions[] = [];
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }),
    Capacitor: app ? { isNativePlatform: () => true, Plugins: native ? { EhlaqlyLocation: native } : {} } : undefined });
  vi.stubGlobal('navigator', { userAgent: ua, maxTouchPoints: 5, onLine: online,
    permissions: web ? { query: async () => ({ state: web, addEventListener: () => {} }) } : undefined,
    geolocation: { getCurrentPosition: (ok: (p: unknown) => void, fail: (e: unknown) => void, o: PositionOptions) => {
      const r = readings[Math.min(asked.length, readings.length - 1)];
      asked.push(o);
      if ('code' in r) fail(r); else ok(r);
    } } });
  return { asked, store };
}
beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe('which switch to ask for', () => {
  it('asks for the permission, then the service, then nothing', () => {
    expect(blockedBy({ permission: 'prompt', gps: false })).toBe('permission');
    expect(blockedBy({ permission: 'granted', gps: false })).toBe('gps');
    expect(blockedBy({ permission: 'granted', gps: true })).toBeNull();
    expect(blockedBy({ permission: 'granted', gps: null })).toBeNull();
    expect(blockedBy({ permission: 'denied', gps: true })).toBe('permission');
    expect(blockedBy({ permission: 'denied', gps: false })).toBe('gps');   // an iPhone calls everything denied while the service is off
  });
  it('tells a closed service from a weak signal', () => {
    const page = { permission: 'granted', gps: null } as const;
    expect(failedBy('denied', page, 'android', true)).toBe('gps');
    expect(failedBy('unavailable', page, 'android', true)).toBe('gps');
    expect(failedBy('unavailable', page, 'android', false)).toBeNull();   // no internet: not the switch
    expect(failedBy('unavailable', page, 'desktop', true)).toBeNull();
    expect(failedBy('timeout', page, 'android', true)).toBeNull();
    expect(failedBy('unavailable', { permission: 'granted', gps: true }, 'android-app', true)).toBeNull();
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
    expect(await readStatus()).toEqual({ permission: 'granted', gps: null });
    device({ native: { status: async () => ({ permission: 'granted', services: false }) } });
    expect(await readStatus()).toEqual({ permission: 'granted', gps: false });
  });
  it('an old app build is not believed when its web view says denied: a reading that worked is', async () => {
    device({ app: true, web: 'denied' });
    expect(await readStatus()).toEqual({ permission: 'unknown', gps: null });
    device({ app: true, web: 'denied', worked: true });
    expect(await readStatus()).toEqual({ permission: 'granted', gps: null });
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
    expect(await findPlace(() => {})).toMatchObject({ ok: false, blocked: 'permission', status: { permission: 'unknown' } });
    expect(store.size).toBe(0);
  });
});

it('every sentence of the location sheet has its English', () => {
  const sheet = fs.readFileSync('src/components/LocationSheet.tsx', 'utf8');
  const said = [...sheet.matchAll(/'([^'\n]*[\u0600-\u06ff][^'\n]*)'/g)].map((m) => m[1]);
  expect(said.length).toBeGreaterThan(20);
  expect(said.filter((x) => !(x in EN))).toEqual([]);
});
