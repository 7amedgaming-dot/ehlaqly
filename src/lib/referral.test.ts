import { describe, expect, it } from 'vitest';
import { markRefDone, readRef, rememberRef } from './referral';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe('QR referral on this device', () => {
  it('only a visit from the QR / link counts, and the first shop wins', () => {
    const s = mem();
    expect(rememberRef(s, 'shopA', '')).toBe(false);
    expect(rememberRef(s, 'shopA', '?r=1')).toBe(true);
    expect(rememberRef(s, 'shopB', '?r=1')).toBe(false);
    expect(readRef(s)).toBe('shopA');
  });
  it('expires after 30 days and is told to the database once', () => {
    const s = mem();
    rememberRef(s, 'shopA', '?r=1', 0);
    expect(readRef(s, 31 * 86400000)).toBeNull();
    const t = mem();
    rememberRef(t, 'shopA', '?r=1');
    markRefDone(t, 'shopA');
    expect(readRef(t)).toBeNull();
  });
});
