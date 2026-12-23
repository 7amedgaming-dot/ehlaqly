import { describe, expect, it } from 'vitest';
import { isBot, nextVisit, visitOk, visitSource } from './visits';

describe('site visits (V4 3.2)', () => {
  it('names the source from the link first, then the page the visitor came from', () => {
    const from = (search: string, ref = '') => visitSource(search, ref, 'ehlaqly.com');
    expect(from('?utm_source=FB', 'https://www.google.com/')).toBe('facebook');
    expect(from('?utm_source=flyer')).toBe('other');
    expect(from('?utm_source=constructor')).toBe('other');
    expect(['', 'https://ehlaqly.com/app', 'https://accounts.google.com/', 'android-app://com.ehlaqly.app/'].map((r) => from('', r))).toEqual(Array(4).fill('direct'));
    expect(['https://www.google.com.eg/', 'https://l.facebook.com/', 'https://l.instagram.com/', 'https://web.whatsapp.com/', 'https://www.tiktok.com/', 'https://m.youtube.com/',
      'android-app://com.google.android.googlequicksearchbox/', 'https://notfacebook.com/'].map((r) => from('', r)))
      .toEqual(['google', 'facebook', 'instagram', 'whatsapp', 'tiktok', 'youtube', 'google', 'other']);
  });
  it('counts a device once a Cairo day, and a new visit after 30 idle minutes', () => {
    const at = Date.parse('2026-12-23T12:00:00Z'), min = 60_000;
    expect(nextVisit(null, at)).toEqual({ first: true });
    expect(nextVisit(`2026-12-23|${at - 29 * min}`, at)).toBeNull();
    expect(nextVisit(`2026-12-23|${at - 30 * min}`, at)).toEqual({ first: false });
    expect(nextVisit(`2026-12-22|${at - min}`, at)).toEqual({ first: true });
    expect(nextVisit('2026-12-23|x', at)).toEqual({ first: false });
    expect(nextVisit('2026-12-22|1', Date.parse('2026-12-22T22:30:00Z'))).toEqual({ first: true });   // already the 23rd in Cairo
  });
  it('takes only the known words, and leaves robots out', () => {
    expect(visitOk({ device: 'app', source: 'direct', first: true })).toBe(true);
    for (const b of [null, 'x', {}, { device: 'tv', source: 'direct', first: true }, { device: 'app', source: 'x', first: true }, { device: 'app', source: 'direct', first: 1 }]) expect(visitOk(b)).toBe(false);
    expect(['Mozilla/5.0 (compatible; Googlebot/2.1)', 'facebookexternalhit/1.1', 'HeadlessChrome/131', null].map(isBot)).toEqual([true, true, true, true]);
    expect(isBot('Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/131.0.0.0 Mobile Safari/537.36')).toBe(false);
  });
});
