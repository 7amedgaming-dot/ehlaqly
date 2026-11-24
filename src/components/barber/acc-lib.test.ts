import { describe, expect, it } from 'vitest';
import { charges, num, toCsv } from './acc-lib';

describe('accounting helpers', () => {
  it('CSV keeps Arabic, quotes commas and quotes', () => {
    const csv = toCsv([{ a: 'إيجار, شهر', b: 'قال "تمام"' }, { a: 1, b: null }], [{ key: 'a', label: 'النوع' }, { key: 'b', label: 'ملاحظة' }]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('"إيجار, شهر"');
    expect(csv).toContain('"قال ""تمام"""');
    expect(csv.split('\r\n')).toHaveLength(3);
  });
  it('typed numbers accept Arabic digits', () => {
    expect(num('١٢٥')).toBe(125);
    expect(num('12.5')).toBe(12.5);
  });
  it('service charge, then tax on top, whole pounds', () => {
    expect(charges(200, 10, 14)).toEqual({ service: 20, tax: 31 });
    expect(charges(200, 0, 0)).toEqual({ service: 0, tax: 0 });
  });
});
