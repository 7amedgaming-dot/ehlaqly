/** Small display helpers shared by several screens. */

/**
 * The locale for numbers and dates on screen: the person's language, read from <html lang>, which
 * PrefsProvider sets before every render that follows a language change. Arabic before the first paint.
 */
export const uiLocale = () => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en-GB' : 'ar-EG');

/** "3:30 م" in Cairo time ("3:30 PM" in English). */
export function clock(ms: number) {
  const s = new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
  return uiLocale() === 'en-GB' ? s : s.replace('AM', 'ص').replace('PM', 'م');
}

/** "600 متر" / "1.4 كيلو" — easier to picture than "0.6 كم". English: "600 m" / "1.4 km". */
export const fmtDist = (km: number, lang: 'ar' | 'en' = 'ar') => {
  const m = Math.max(100, Math.round(km * 10) * 100);
  if (lang === 'en') return km < 1 ? `${m} m` : `${km} km`;
  return km < 1 ? `${m} متر` : `${km} كيلو`;
};

export const PHONE_RE = /^01[0125]\d{8}$/;

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits → 0-9; everything else stays. */
export const latinDigits = (v: string) =>
  v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/** What a number field keeps: digits only (Arabic digits converted), cut to `max`. */
export const onlyDigits = (v: string, max = 15) => latinDigits(v).replace(/\D/g, '').slice(0, max);

/** A phone field: digits and a leading «+» (Arabic digits converted). */
export const onlyPhone = (v: string, max = 16) => latinDigits(v).replace(/[^\d+]/g, '').slice(0, max);

/** An amount with decimals: digits and one «.» («٫» counts as the point). */
export const onlyNumber = (v: string, max = 12) => {
  const s = latinDigits(v).replace(/٫/g, '.').replace(/[^\d.]/g, '');
  const i = s.indexOf('.');
  return (i < 0 ? s : s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, '')).slice(0, max);
};
