import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookingAttempt, clearBookingAttempt } from './booking-attempt';

describe('booking attempt', () => {
  const key = 'booking-fixture';
  const stored = new Map<string, string>();
  beforeEach(() => {
    stored.clear();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, value: string) => stored.set(k, value),
      removeItem: (k: string) => stored.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reuses the same request across a reload and creates a fresh key after success', async () => {
    const booking = { name: 'Private fixture', date: '2026-12-05' };
    const first = await bookingAttempt(key, null, booking);
    expect((await bookingAttempt(key, null, booking)).key).toBe(first.key);
    expect(stored.get(key)).not.toContain(booking.name);
    const edited = await bookingAttempt(key, first, { ...booking, date: '2026-12-06' });
    expect(edited.key).not.toBe(first.key);
    clearBookingAttempt(key);
    expect((await bookingAttempt(key, null, booking)).key).not.toBe(first.key);
  });

  it('can retry with in-memory state when device storage is blocked', async () => {
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('blocked'); } });
    const booking = { services: ['hair'] };
    const first = await bookingAttempt(key, null, booking);
    expect((await bookingAttempt(key, first, booking)).key).toBe(first.key);
  });
});
