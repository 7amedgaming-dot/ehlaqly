import { describe, expect, it } from 'vitest';
import { englishReady, loadEnglish, translate } from './i18n';

describe('English dictionary on demand (refactor PR 9)', () => {
  it('stays Arabic until loaded, then translates', async () => {
    expect(englishReady()).toBe(false);
    expect(translate('en', 'تفعيل الموقع')).toBe('تفعيل الموقع');
    await loadEnglish();
    expect(englishReady()).toBe(true);
    expect(translate('en', 'تفعيل الموقع')).not.toBe('تفعيل الموقع');
    expect(translate('ar', 'تفعيل الموقع')).toBe('تفعيل الموقع');
  });

  it('is not imported statically by i18n.ts', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync(new URL('./i18n.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/^import .*i18n-en/m);
  });
});
