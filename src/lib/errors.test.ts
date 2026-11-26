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
