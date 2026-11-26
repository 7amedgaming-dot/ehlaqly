import { describe, expect, it } from 'vitest';
import { latinDigits, onlyDigits } from './format';

describe('numeric input', () => {
  it('normalizes mixed Arabic and Latin input and keeps leading zeros', () => {
    expect(onlyDigits('٠10-٢٣٤٥٦٧٨')).toBe('0102345678');
    expect(onlyDigits('')).toBe('');
  });

  it('preserves text and punctuation in payment references', () => {
    expect(latinDigits('معاملة A-١٢3')).toBe('معاملة A-123');
  });
});
