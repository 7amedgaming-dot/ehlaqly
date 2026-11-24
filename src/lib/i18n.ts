/**
 * Arabic and English. Arabic is the source: screens call t('النص بالعربي'), and English comes from
 * this dictionary. A string missing here simply stays Arabic, so nothing ever shows a raw key.
 * Placeholders: {name} in both texts, filled from `vars`.
 */
import type { Lang } from './prefs';
import { EN } from './i18n-en';

export type Vars = Record<string, string | number>;

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);

export function translate(lang: Lang, ar: string, vars?: Vars): string {
  if (lang === 'en') { const en = EN[ar]; if (en !== undefined) return fill(en, vars); }
  return fill(ar, vars);
}

export const hasEnglish = (ar: string) => ar in EN;

/** Numbers in the person's language (Arabic-Indic digits in Arabic). */
export const fmtNum = (n: number, lang: Lang) => n.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');

/** A date (and time) in the person's language, Cairo time. */
export const fmtDate = (d: Date | string, lang: Lang, withTime = false) =>
  new Date(d).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', year: 'numeric', ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
