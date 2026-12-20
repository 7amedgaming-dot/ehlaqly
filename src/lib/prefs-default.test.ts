import { describe, expect, it } from 'vitest';
import { cleanPrefs, DEFAULT_PREFS, PREFS_BOOT } from './prefs';

// Owner's decision (2026-12-08): the app opens light and «احترافي»; dark and the other styles stay a choice.
describe('default look', () => {
  it('is light and pro with nothing saved', () => {
    expect(DEFAULT_PREFS.theme).toBe('light');
    expect(DEFAULT_PREFS.style).toBe('pro');
    expect(cleanPrefs({})).toMatchObject({ theme: 'light', style: 'pro' });
  });

  it('keeps a choice the person made', () => {
    expect(cleanPrefs({ theme: 'dark', style: 'classic' })).toMatchObject({ theme: 'dark', style: 'classic' });
    expect(cleanPrefs({ theme: 'system', style: 'current' })).toMatchObject({ theme: 'system', style: 'current' });
  });

  it('the boot script paints light and pro before the first frame', () => {
    const attrs: Record<string, string> = {};
    const html = {
      setAttribute: (k: string, v: string) => { attrs[k] = v; },
      removeAttribute: (k: string) => { delete attrs[k]; },
    };
    const run = (saved: object | null) => {
      for (const k of Object.keys(attrs)) delete attrs[k];
      const store = { getItem: () => (saved ? JSON.stringify(saved) : null) };
      new Function('localStorage', 'document', PREFS_BOOT)(store, { documentElement: html });
      return { ...attrs };
    };
    expect(run(null)).toMatchObject({ 'data-theme': 'light', 'data-style': 'pro' });
    expect(run({ theme: 'dark', style: 'current' })).toMatchObject({ 'data-theme': 'dark', 'data-style': 'current' });
    for (const theme of ['light', 'dark', 'system']) {
      const prefs = cleanPrefs({ style: 'glass', theme, lang: 'en', motion: 'reduce' });
      expect(prefs).toMatchObject({ style: 'glass', theme });
      const firstFrame = run(prefs);
      expect(firstFrame).toMatchObject({ 'data-style': 'glass', 'data-motion': 'reduce' });
      expect(firstFrame['data-theme']).toBe(theme === 'system' ? undefined : theme);
    }
    expect(run({ style: 'unsupported' })['data-style']).toBe('pro');
    expect(cleanPrefs({ style: 'unsupported' }).style).toBe('pro');
    expect(run({ theme: 'system' })['data-theme']).toBeUndefined();
  });
});
