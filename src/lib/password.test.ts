import { describe, expect, it } from 'vitest';
import { newPasswordError, passwordStrength } from './password';

describe('newPasswordError', () => {
  it('needs at least 6 characters', () => { expect(newPasswordError('12345', '12345')).toMatch(/6/); expect(newPasswordError('123456', '123456')).toBeNull(); });
  it('caps at 72 characters', () => { const p = 'a'.repeat(73); expect(newPasswordError(p, p)).toMatch(/72/); });
  it('must differ from the current one', () => expect(newPasswordError('secret12', 'secret12', 'secret12')).toMatch(/غير الحالية/));
  it('must match its repeat', () => expect(newPasswordError('secret12', 'secret13', 'old')).toMatch(/مش زي بعض/));
  it('accepts a good password', () => expect(newPasswordError('secret12', 'secret12', 'old')).toBeNull());
});

describe('passwordStrength', () => {
  it('rates short passwords weak', () => expect(passwordStrength('abc12')).toBe(0));
  it('rates long mixed passwords strong', () => expect(passwordStrength('barber2026x')).toBe(2));
  it('rates long single-kind passwords ok', () => expect(passwordStrength('abcdefghij')).toBe(1));
});
