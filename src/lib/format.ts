/** Small display helpers shared by several screens. */

/** "3:30 م" in Cairo time. */
export function clock(ms: number) {
  return new Date(ms)
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })
    .replace('AM', 'ص')
    .replace('PM', 'م');
}

/** "600 متر" / "1.4 كيلو" — easier to picture than "0.6 كم". */
export const fmtDist = (km: number) => (km < 1 ? `${Math.max(100, Math.round(km * 10) * 100)} متر` : `${km} كيلو`);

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
