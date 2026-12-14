/**
 * Arabic and English. Arabic is the source: screens call t('النص بالعربي'), and English comes from
 * the dictionary in i18n-en.ts. A string missing there simply stays Arabic, so nothing ever shows a raw key.
 * Placeholders: {name} in both texts, filled from `vars`.
 *
 * The dictionary is big (~90 KB gzip), so it is loaded only when someone picks English (refactor PR 9):
 * call `loadEnglish()`; until it resolves, English screens show the Arabic text.
 */
import type { Lang } from './prefs';

export type Vars = Record<string, string | number | null | undefined>;

let EN: Record<string, string> | null = null;
let loading: Promise<void> | null = null;

/** Loads the English dictionary once. Resolves when `translate('en', …)` gives English. */
export function loadEnglish(): Promise<void> {
  if (EN) return Promise.resolve();
  loading ??= import('./i18n-en').then((m) => { EN = m.EN; }).catch((e) => { loading = null; throw e; });
  return loading;
}

/** Is the English dictionary loaded? */
export const englishReady = () => EN !== null;

// a number placeholder follows the screen's digits (Arabic-Indic in Arabic), so «٥٦ محل» and «1 كرسي فاضي» never mix
const fill = (s: string, lang: Lang, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => {
  if (!(k in vars)) return m;
  const v = vars[k];
  return typeof v === 'number' ? fmtNum(v, lang) : String(v ?? '');
}) : s);

export function translate(lang: Lang, ar: string | null | undefined, vars?: Vars): string {
  if (ar == null) return '';
  if (lang === 'en' && EN) { const en = EN[ar]; if (en !== undefined) return fill(en, lang, vars); }
  return fill(ar, lang === 'en' && EN ? 'en' : 'ar', vars);
}

/**
 * The locale for numbers and dates on screen: Arabic-Indic digits in Arabic, Latin in English.
 * Read from <html lang>, which PrefsProvider keeps in step with the person's choice (R3.5).
 */
export const uiLocale = (): string => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en-GB' : 'ar-EG');
/** A shop code in the screen's digits, never grouped (١٠٠٥, not ١٬٠٠٥). */
// pass lang in server-rendered screens: <html lang> can already be 'en' while React hydrates in Arabic
export const fmtCode = (n: number, lang?: Lang): string => n.toLocaleString(lang ? (lang === 'en' ? 'en-GB' : 'ar-EG') : uiLocale(), { useGrouping: false });

/** Numbers in the person's language (Arabic-Indic digits in Arabic). */
export const fmtNum = (n: number, lang: Lang) => n.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');
