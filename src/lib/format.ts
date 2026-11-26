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

/** Keep mixed-language numeric input intact before validation or filtering. */
export const latinDigits = (v: string) => v.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
export const onlyDigits = (v: string) => latinDigits(v).replace(/\D/g, '');
