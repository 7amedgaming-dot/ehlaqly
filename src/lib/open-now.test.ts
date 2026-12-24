import { describe, expect, it } from 'vitest';
import { openKind, openSlot } from './open-now';

describe('open now (Admin 4.0, 4.2أ)', () => {
  it('sends only the kind, and leaves the admin team out', () => {
    const me = (loggedIn: boolean, role: string | null) => openKind(JSON.stringify({ v: 1, me: { loggedIn, role } }));
    expect([me(true, 'customer'), me(true, 'barber'), me(false, null), me(true, 'admin')]).toEqual(['customer', 'barber', 'visitor', null]);
    expect([openKind(null), openKind('{broken'), openKind('{}')]).toEqual(['visitor', 'visitor', 'visitor']);
  });
  it('changes every five minutes on the clock', () => {
    const at = Date.parse('2026-12-24T10:05:00Z');
    expect(openSlot(at + 299_999)).toBe(openSlot(at));
    expect(openSlot(at - 1)).toBe(openSlot(at) - 1);
  });
});
