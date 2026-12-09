import { describe, expect, it } from 'vitest';
import { arabicDigits, AppError, errorCode, toAppError } from './errors';

describe('stable error codes', () => {
  it('keeps the Arabic message and reads the code from the hint', () => {
    const e = toAppError({ message: 'عندك حجز شغال بالفعل.', hint: 'booking_active' });
    expect(e).toBeInstanceOf(AppError);
    expect(e.message).toBe('عندك حجز شغال بالفعل.');
    expect(errorCode(e)).toBe('booking_active');
  });

  it('ignores hints that are not codes (free text from Postgres)', () => {
    expect(errorCode(toAppError({ message: 'x', hint: 'No function matches the given name and argument types.' }))).toBeNull();
    expect(errorCode(toAppError({ message: 'x', hint: null }))).toBeNull();
  });

  it('falls back to a generic message, and plain errors have no code', () => {
    expect(toAppError({}).message).toBe('حصلت مشكلة. جرّب تاني.');
    expect(errorCode(new Error('boom'))).toBeNull();
  });
});

describe('database messages use Arabic digits on Arabic screens', () => {
  it('converts the numbers in an Arabic message', () => {
    expect(arabicDigits('اسم المحل من 2 لـ 80 حرف.')).toBe('اسم المحل من ٢ لـ ٨٠ حرف.');
    expect(arabicDigits('سنين الخبرة من 0 لـ 60.')).toBe('سنين الخبرة من ٠ لـ ٦٠.');
  });
  it('leaves English messages and long numbers (phones) alone', () => {
    expect(arabicDigits('Invalid input 42')).toBe('Invalid input 42');
    expect(arabicDigits('الرقم 01012345678 مربوط')).toBe('الرقم 01012345678 مربوط');
  });
  it('every database error goes through it', () => {
    expect(toAppError({ message: 'أقصى عدد 30 كرسي.' }).message).toBe('أقصى عدد ٣٠ كرسي.');
  });
});

describe('technical messages become plain Arabic with a next step (decision 55)', () => {
  it('maps the network, the sign-in, permissions, timeouts and duplicates', () => {
    const net = toAppError({ message: 'TypeError: Failed to fetch' });
    expect(net.message).toMatch(/النت فاصل.*جرّب تاني/);
    expect(errorCode(net)).toBe('offline');
    expect(errorCode(toAppError({ message: 'JWT expired' }))).toBe('session_expired');
    expect(toAppError({ message: 'permission denied for function pos_sell' }).message).toMatch(/مش مسموح.*صاحب المحل/);
    expect(toAppError({ message: 'canceling statement due to statement timeout' }).message).toMatch(/استنى/);
    expect(toAppError({ message: 'duplicate key value violates unique constraint "x"' }).message).toMatch(/متسجلة قبل كده/);
  });
  it('never shows an unknown English message; Arabic messages from the database stay', () => {
    expect(toAppError({ message: 'column "x" does not exist' }).message).toBe('حصلت مشكلة. جرّب تاني، ولو فضلت كلّم الدعم.');
    expect(toAppError({ message: 'مفيش وردية مفتوحة.' }).message).toBe('مفيش وردية مفتوحة.');
  });
});
