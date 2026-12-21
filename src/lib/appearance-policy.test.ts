import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, PREFS_BOOT } from './prefs';
import { effectiveAppearance, readAppearance } from './appearance-policy';
describe('central appearance', () => {
  it('accepts only enabled known appearance values', () => {
    expect(readAppearance({ on: true, message: '{"theme":"dark","style":"glass"}' })).toEqual({ theme: 'dark', style: 'glass' });
    for (const v of [null, [], { on: false, message: '{}' }, { on: true, message: 'broken' },
      { on: true, message: '{"theme":"evil","style":"pro"}' }, { on: true, message: 'null' }]) expect(readAppearance(v)).toBeNull();
  });
  it('preserves personal preferences and restores them on release', () => {
    const original = { ...DEFAULT_PREFS, lang: 'en' as const, motion: 'reduce' as const };
    const effective = effectiveAppearance(original, { theme: 'dark', style: 'glass' });
    expect(effective).toEqual({ ...original, theme: 'dark', style: 'glass' });
    expect(original.theme).toBe(DEFAULT_PREFS.theme);
    expect(effectiveAppearance(original, null)).toBe(original);
  });
  it('paints the cached policy before boot without replacing personal accessibility settings', () => {
    const attrs: Record<string, string> = {};
    const html = { setAttribute: (key: string, value: string) => { attrs[key] = value; },
      removeAttribute: (key: string) => { delete attrs[key]; } };
    const store = { getItem: (key: string) => key === 'ehlaqly:appearance'
      ? JSON.stringify({ theme: 'dark', style: 'glass' })
      : JSON.stringify({ theme: 'light', style: 'classic', motion: 'reduce', text: 'xl' }) };
    new Function('localStorage', 'document', PREFS_BOOT)(store, { documentElement: html });
    expect(attrs).toMatchObject({ 'data-theme': 'dark', 'data-style': 'glass', 'data-motion': 'reduce', 'data-text': 'xl' });
  });
});
