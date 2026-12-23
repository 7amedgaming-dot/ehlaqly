import { describe, expect, it } from 'vitest';
import { androidUpdateDue, snoozed } from './android-update';

describe('Android update prompt (V4 7.8)', () => {
  it('asks only the store app, and only when it is older than Google Play', () => {
    const app = (build?: string, id = 'com.ehlaqly.app') => androidUpdateDue({ id, build }, 120);
    expect(app('119')).toBe(true);
    expect([app('120'), app('121'), app('119', 'com.ehlaqly.app.dev'), app(undefined), app(''), app('x'), androidUpdateDue(null, 120)])
      .toEqual([false, false, false, false, false, false, false]);
  });
  it('stays quiet for 3 days after «مش دلوقتي», but not for a newer version', () => {
    const day = 86400000, at = 1000 * day;
    expect(snoozed(`120:${at}`, at + 2 * day, 120)).toBe(true);
    expect(snoozed(`120:${at}`, at + 3 * day, 120)).toBe(false);
    expect(snoozed(`120:${at}`, at + day, 121)).toBe(false);
    expect(snoozed(`120:${at}`, at - day, 120)).toBe(false);   // the phone's clock was wrong
    expect([snoozed(null, at, 120), snoozed('broken', at, 120)]).toEqual([false, false]);
  });
});
