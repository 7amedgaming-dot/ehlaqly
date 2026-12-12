import { describe, expect, it } from 'vitest';
import { locationMoved, GPS_MESSAGE, LOW_ACCURACY_M, approximate, locate } from './location';
import { directionsUrl } from './maps';

const geo = (fn: (ok: PositionCallback, err: PositionErrorCallback) => void) => ({ getCurrentPosition: fn } as Pick<Geolocation, 'getCurrentPosition'>);
const pos = (lat: number, lng: number, accuracy: number) => ({ coords: { latitude: lat, longitude: lng, accuracy } } as GeolocationPosition);
const err = (code: number) => ({ code } as GeolocationPositionError);

describe('location service', () => {
  it('a good fix is the place', async () => {
    expect(await locate(geo((ok) => ok(pos(29.97, 32.53, 25))))).toEqual({ ok: true, lat: 29.97, lng: 32.53, accuracy: 25 });
  });
  it('GPS denied, timed out, unavailable or missing never gives a place', async () => {
    expect(await locate(geo((_, e) => e(err(1))))).toEqual({ ok: false, reason: 'denied' });
    expect(await locate(geo((_, e) => e(err(3))))).toEqual({ ok: false, reason: 'timeout' });
    expect(await locate(geo((_, e) => e(err(2))))).toEqual({ ok: false, reason: 'unavailable' });
    expect(await locate(undefined)).toEqual({ ok: false, reason: 'unsupported' });
    expect(await locate(geo(() => { /* never answers */ }), 10)).toEqual({ ok: false, reason: 'timeout' });
  });
  it('a rough fix is refused, and a broken one too', async () => {
    expect(await locate(geo((ok) => ok(pos(30, 31, LOW_ACCURACY_M + 500))))).toEqual({ ok: false, reason: 'low_accuracy', accuracy: 1500 });
    expect(await locate(geo((ok) => ok(pos(NaN, 31, 10))))).toEqual({ ok: false, reason: 'unavailable' });
  });
  it('every failure has a message; only GPS distances are exact', () => {
    expect(Object.keys(GPS_MESSAGE).sort()).toEqual(['denied', 'low_accuracy', 'timeout', 'unavailable', 'unsupported']);
    expect(approximate('gps')).toBe(false);
    expect(approximate('area')).toBe(true);
    expect(approximate('map')).toBe(true);
  });
  it('directions are a Google Maps link with the destination only', () => {
    expect(directionsUrl(29.9701, 32.5262)).toBe('https://www.google.com/maps/dir/?api=1&destination=29.970100,32.526200');
    expect(directionsUrl(NaN, 1)).toBeNull();
    expect(directionsUrl(100, 1)).toBeNull();
  });
});

it('only refreshes after meaningful movement relative to GPS accuracy', () => {
  const from = { lat: 30, lng: 31, accuracy: 100 };
  expect(locationMoved(from, { lat: 30.002, lng: 31, accuracy: 100 })).toBe(false);
  expect(locationMoved(from, { lat: 30.006, lng: 31, accuracy: 100 })).toBe(true);
  expect(locationMoved(from, { lat: 30.006, lng: 31, accuracy: 900 })).toBe(false);
});

it('supports a stricter, fresh reading for an explicitly selected shop pin', async () => {
  const device = {
    getCurrentPosition: (success: PositionCallback, _error?: PositionErrorCallback | null, options?: PositionOptions) => {
      expect(options?.maximumAge).toBe(0);
      success({ coords: { latitude: 30, longitude: 31, accuracy: 90 } } as GeolocationPosition);
    },
  };
  await expect(locate(device, 100, { accuracyLimit: 50, maximumAge: 0 }))
    .resolves.toEqual({ ok: false, reason: 'low_accuracy', accuracy: 90 });
});
