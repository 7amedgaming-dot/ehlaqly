import { describe, expect, it } from 'vitest';
import { SOCIAL_PACKAGES, MARKETING_PACKAGES, quoteAdvertising } from './marketing-catalog';

describe('marketing catalog', () => {
  it('preserves the approved monthly prices and inclusive advertising values', () => {
    expect(SOCIAL_PACKAGES.map(p => p.monthlyPrice)).toEqual([1500, 3000, 5000]);
    expect(MARKETING_PACKAGES.map(p => p.monthlyPrice)).toEqual([3000, 6000, 15000]);
    expect(MARKETING_PACKAGES.map(p => p.advertisingValue)).toEqual([1500, 3000, 10000]);
  });
  it('quotes the 250 EGP seven-day example in piastres', () => {
    expect(quoteAdvertising(250, 7)).toEqual({budget:175000, commission:52500, discount:15750, finalCommission:36750, tax:24500, total:236250});
  });
  it.each([[5000,1500],[10000,2500],[20000,4000],[30000,5000],[50000,6000]])('calculates progressive commission at %s EGP', (budget, commission) => {
    expect(quoteAdvertising(budget / 5, 5).commission).toBe(commission * 100);
  });
  it('rejects invalid inputs', () => {
    for (const [daily, days] of [[149,7],[150,2],[NaN,7],[250,3.5],[-150,7],[150,366]]) {
      expect(() => quoteAdvertising(daily, days)).toThrow(RangeError);
    }
  });
});
