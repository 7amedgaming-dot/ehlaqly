import { describe, expect, it } from 'vitest';
import { installKind, lpKindOk, lpSectionOk, lpSource } from './lp';
import { PLAY_URL } from './support';

describe('landing signup source (LP3-01)', () => {
  it('keeps only the utm/ref tags, as plain short words', () => {
    expect(lpSource('?utm_source=facebook&utm_campaign=cairo_dec&ref=landing&phone=0100&utm_medium=x%20y')).toEqual({ utm_source: 'facebook', utm_campaign: 'cairo_dec', ref: 'landing' });
    expect(lpSource('?utm_source=' + 'a'.repeat(65))).toBeNull();
    expect(lpSource('')).toBeNull();
  });
});

describe('install counts (V4 3.1)', () => {
  it('counts only our own Play link and APK file, and the route takes them', () => {
    expect([PLAY_URL, '/ehlaqly.apk', '/app', 'https://play.google.com/store/apps/details?id=other', null].map(installKind))
      .toEqual(['play_open', 'apk_download', null, null, null]);
    for (const k of ['play_open', 'apk_download', 'pwa_installed']) expect(lpKindOk(k)).toBe(true);
    for (const d of ['android', 'iphone', 'computer']) expect(lpSectionOk(d)).toBe(true);
  });
});
