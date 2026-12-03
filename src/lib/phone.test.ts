import { describe, expect, it } from 'vitest';
import { bookingWhatsApp, COUNTRIES, DEFAULT_COUNTRY, phoneLogin, profilePhone, toE164 } from './phone';

const c = (code: string) => COUNTRIES.find((x) => x.code === code)!;

describe('phone numbers', () => {
  it('Egypt is the default and accepts every way people type it', () => {
    expect(DEFAULT_COUNTRY.code).toBe('EG');
    for (const typed of ['01001234567', '1001234567', '201001234567', '00201001234567'])
      expect(toE164(c('EG'), typed)).toBe('+201001234567');
    expect(toE164(c('EG'), '01301234567')).toBeNull();     // no 013 network
    expect(toE164(c('EG'), '0100123456')).toBeNull();      // too short
  });

  it('other countries', () => {
    expect(toE164(c('SA'), '0501234567')).toBe('+966501234567');
    expect(toE164(c('AE'), '501234567')).toBe('+971501234567');
    expect(toE164(c('KW'), '5123')).toBeNull();
  });

  it('profile keeps Egyptian numbers local; sign-in name is the international number', () => {
    expect(profilePhone('+201001234567')).toBe('01001234567');
    expect(profilePhone('+966501234567')).toBe('+966501234567');
    expect(phoneLogin('+201001234567')).toBe('201001234567@phone.ehlaqly.app');
  });
});

describe('booking contact', () => {
  it('links valid stored Egyptian and international numbers to WhatsApp', () => {
    expect(bookingWhatsApp('٠١٠ ١٢٣٤ ٥٦٧٨')).toBe('https://wa.me/201012345678');
    expect(bookingWhatsApp('+971 501234567')).toBe('https://wa.me/971501234567');
    expect(bookingWhatsApp('02 1234 5678')).toBeNull();
    expect(bookingWhatsApp('call01012345678')).toBeNull();
    expect(bookingWhatsApp(null)).toBeNull();
  });
});
