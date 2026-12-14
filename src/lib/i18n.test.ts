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

describe('number placeholders follow the screen language', () => {
  it('uses Arabic-Indic digits on Arabic screens and keeps strings as given', () => {
    expect(translate('ar', '{n} كرسي فاضي', { n: 1 })).toBe('١ كرسي فاضي');
    expect(translate('ar', 'من {n} جنيه', { n: 1500 })).toBe('من ١٬٥٠٠ جنيه');
    expect(translate('ar', 'الكود {code}', { code: '0123' })).toBe('الكود 0123');
  });
});

describe('fmtCode', () => {
  it('shows a shop code without thousands separators', async () => {
    const { fmtCode } = await import('./i18n');
    expect(fmtCode(1005)).toBe('١٠٠٥');
  });
});
