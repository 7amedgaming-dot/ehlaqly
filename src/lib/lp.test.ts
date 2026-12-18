import { describe, expect, it } from 'vitest';
import { lpSource } from './lp';

describe('landing signup source (LP3-01)', () => {
  it('keeps only the utm/ref tags, as plain short words', () => {
    expect(lpSource('?utm_source=facebook&utm_campaign=cairo_dec&ref=landing&phone=0100&utm_medium=x%20y')).toEqual({ utm_source: 'facebook', utm_campaign: 'cairo_dec', ref: 'landing' });
    expect(lpSource('?utm_source=' + 'a'.repeat(65))).toBeNull();
    expect(lpSource('')).toBeNull();
  });
});
