/**
 * Arabic and English. Arabic is the source: screens call t('النص بالعربي'), and English comes from
 * this dictionary. A string missing here simply stays Arabic, so nothing ever shows a raw key.
 * Placeholders: {name} in both texts, filled from `vars`.
 */
import type { Lang } from './prefs';
import { EN } from './i18n-en';

export type Vars = Record<string, string | number | null | undefined>;

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k] ?? '') : m)) : s);

export function translate(lang: Lang, ar: string | null | undefined, vars?: Vars): string {
  if (ar == null) return '';
  if (lang === 'en') { const en = EN[ar]; if (en !== undefined) return fill(en, vars); }
  return fill(ar, vars);
}

/**
 * The locale for numbers and dates on screen: Arabic-Indic digits in Arabic, Latin in English.
 * Read from <html lang>, which PrefsProvider keeps in step with the person's choice (R3.5).
 */
export const uiLocale = (): string => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en-GB' : 'ar-EG');

/** Numbers in the person's language (Arabic-Indic digits in Arabic). */
export const fmtNum = (n: number, lang: Lang) => n.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');

