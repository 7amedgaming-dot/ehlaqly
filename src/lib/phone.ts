/**
 * Phone numbers for sign-in: the person picks the country, types their number, and we keep it
 * in international form (E.164, e.g. +201001234567). Egypt is the default.
 */
import { latinDigits } from './format';

export type Country = { code: string; dial: string; name: string; flag: string; min: number; max: number };

export const COUNTRIES: Country[] = [
  { code: 'EG', dial: '20', name: 'مصر', flag: '🇪🇬', min: 10, max: 10 },
  { code: 'SA', dial: '966', name: 'السعودية', flag: '🇸🇦', min: 9, max: 9 },
  { code: 'AE', dial: '971', name: 'الإمارات', flag: '🇦🇪', min: 9, max: 9 },
  { code: 'KW', dial: '965', name: 'الكويت', flag: '🇰🇼', min: 8, max: 8 },
  { code: 'QA', dial: '974', name: 'قطر', flag: '🇶🇦', min: 8, max: 8 },
  { code: 'BH', dial: '973', name: 'البحرين', flag: '🇧🇭', min: 8, max: 8 },
  { code: 'OM', dial: '968', name: 'عُمان', flag: '🇴🇲', min: 8, max: 8 },
  { code: 'JO', dial: '962', name: 'الأردن', flag: '🇯🇴', min: 9, max: 9 },
  { code: 'LB', dial: '961', name: 'لبنان', flag: '🇱🇧', min: 7, max: 8 },
  { code: 'IQ', dial: '964', name: 'العراق', flag: '🇮🇶', min: 10, max: 10 },
  { code: 'LY', dial: '218', name: 'ليبيا', flag: '🇱🇾', min: 9, max: 9 },
  { code: 'SD', dial: '249', name: 'السودان', flag: '🇸🇩', min: 9, max: 9 },
  { code: 'MA', dial: '212', name: 'المغرب', flag: '🇲🇦', min: 9, max: 9 },
  { code: 'DZ', dial: '213', name: 'الجزائر', flag: '🇩🇿', min: 9, max: 9 },
  { code: 'TN', dial: '216', name: 'تونس', flag: '🇹🇳', min: 8, max: 8 },
  { code: 'PS', dial: '970', name: 'فلسطين', flag: '🇵🇸', min: 9, max: 9 },
  { code: 'YE', dial: '967', name: 'اليمن', flag: '🇾🇪', min: 9, max: 9 },
  { code: 'SY', dial: '963', name: 'سوريا', flag: '🇸🇾', min: 9, max: 9 },
  { code: 'TR', dial: '90', name: 'تركيا', flag: '🇹🇷', min: 10, max: 10 },
  { code: 'GB', dial: '44', name: 'بريطانيا', flag: '🇬🇧', min: 10, max: 10 },
  { code: 'DE', dial: '49', name: 'ألمانيا', flag: '🇩🇪', min: 10, max: 11 },
  { code: 'FR', dial: '33', name: 'فرنسا', flag: '🇫🇷', min: 9, max: 9 },
  { code: 'IT', dial: '39', name: 'إيطاليا', flag: '🇮🇹', min: 9, max: 10 },
  { code: 'US', dial: '1', name: 'أمريكا / كندا', flag: '🇺🇸', min: 10, max: 10 },
];
export const DEFAULT_COUNTRY = COUNTRIES[0];

/** International form from the picked country and what the person typed, or null if it's not a valid number. */
export function toE164(c: Country, typed: string): string | null {
  let n = latinDigits(typed).replace(/\D/g, '');   // ٠١٠… counts too
  if (n.startsWith('00' + c.dial)) n = n.slice(2 + c.dial.length);
  else if (n.startsWith(c.dial) && n.length > c.max) n = n.slice(c.dial.length);
  n = n.replace(/^0+/, '');
  if (n.length < c.min || n.length > c.max) return null;
  if (c.code === 'EG' && !/^1[0125]\d{8}$/.test(n)) return null;
  return `+${c.dial}${n}`;
}

/** An international number (E.164). */
export const isE164 = (p: string) => /^\+[1-9]\d{7,14}$/.test(p);

export function bookingWhatsApp(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const normalized = latinDigits(phone).replace(/[\s()-]/g, '');
  if (!/^\+?\d+$/.test(normalized)) return null;
  const international = normalized.startsWith('+') ? normalized : toE164(DEFAULT_COUNTRY, normalized);
  return international && isE164(international) ? `https://wa.me/${international.slice(1)}` : null;
}

/** What we keep on the profile: Egyptian numbers stay local (01…), others international. */
export const profilePhone = (e164: string) => (e164.startsWith('+20') ? '0' + e164.slice(3) : e164);

/** Sign-in name for a phone account (no email is ever sent to it). */
export const phoneLogin = (e164: string) => `${e164.replace(/\D/g, '')}@phone.ehlaqly.app`;
