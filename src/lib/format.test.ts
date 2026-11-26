import { describe, expect, it } from 'vitest';
import { latinDigits, onlyDigits, onlyNumber, onlyPhone } from './format';

describe('number fields accept Arabic digits', () => {
  it('converts ٠-٩ and ۰-۹ instead of dropping them', () => {
    expect(latinDigits('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
    expect(latinDigits('۱۲۳')).toBe('123');
    expect(onlyDigits('١٥٠ جنيه')).toBe('150');
    expect(onlyDigits('٠١٠١٢٣٤٥٦٧٨٩٩', 11)).toBe('01012345678');
  });
  it('phones keep a leading +, amounts keep one point', () => {
    expect(onlyPhone('+٢٠ ١٠٠')).toBe('+20100');
    expect(onlyNumber('١٢٫٥')).toBe('12.5');
    expect(onlyNumber('1.2.3')).toBe('1.23');
  });
});
