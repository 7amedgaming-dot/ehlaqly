import { describe, expect, it } from 'vitest';
import { AppError, errorCode, toAppError } from './errors';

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
