import { describe, expect, it } from 'vitest';
import { cleanPrefs, DEFAULT_PREFS, PREFS_BOOT } from './prefs';

describe('default look', () => {
  it('is light and glass with nothing saved', () => {
    expect(DEFAULT_PREFS.theme).toBe('light');
    expect(DEFAULT_PREFS.style).toBe('glass');
    expect(cleanPrefs({})).toMatchObject({ theme: 'light', style: 'glass' });
  });

  it('keeps a choice the person made', () => {
    expect(cleanPrefs({ theme: 'dark', style: 'classic' })).toMatchObject({ theme: 'dark', style: 'classic' });
    expect(cleanPrefs({ theme: 'system', style: 'current' })).toMatchObject({ theme: 'system', style: 'current' });
  });

  it('the boot script paints light and glass before the first frame', () => {
    const attrs: Record<string, string> = {};
    const html = {
      setAttribute: (k: string, v: string) => { attrs[k] = v; },
      removeAttribute: (k: string) => { delete attrs[k]; },
    };
    const run = (saved: object | null) => {
      for (const k of Object.keys(attrs)) delete attrs[k];
      const store = { getItem: (k: string) => (saved && k === 'ehlaqly:prefs' ? JSON.stringify(saved) : null) };
      new Function('localStorage', 'document', PREFS_BOOT)(store, { documentElement: html });
      return { ...attrs };
    };
    expect(run(null)).toMatchObject({ 'data-theme': 'light', 'data-style': 'glass' });
    for (const style of ['pro', 'classic', 'simple', 'current']) {
      expect(run({ style })['data-style']).toBe(style);
      expect(cleanPrefs({ style }).style).toBe(style);
    }
    expect(run({ theme: 'dark', style: 'current' })).toMatchObject({ 'data-theme': 'dark', 'data-style': 'current' });
    for (const theme of ['light', 'dark', 'system']) {
      const prefs = cleanPrefs({ style: 'glass', theme, lang: 'en', motion: 'reduce' });
      expect(prefs).toMatchObject({ style: 'glass', theme });
      const firstFrame = run(prefs);
      expect(firstFrame).toMatchObject({ 'data-style': 'glass', 'data-motion': 'reduce' });
      expect(firstFrame['data-theme']).toBe(theme === 'system' ? undefined : theme);
    }
    // the old default saved without a choice becomes glass; a choice made since then stays
    expect(run({ theme: 'light', style: 'pro' })['data-style']).toBe('glass');
    expect(run({ theme: 'light', style: 'pro', look: 2 })['data-style']).toBe('pro');
    expect(run({ style: 'unsupported' })['data-style']).toBe('glass');
    expect(cleanPrefs({ style: 'unsupported' }).style).toBe('glass');
    expect(run({ theme: 'system' })['data-theme']).toBeUndefined();
  });
});
