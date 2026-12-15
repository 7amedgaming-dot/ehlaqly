import { describe, expect, it } from 'vitest';
import * as catalog from './marketing-catalog';
import { SOCIAL_PACKAGES, MARKETING_PACKAGES } from './marketing-catalog';

describe('marketing catalog', () => {
  it('preserves the approved monthly prices and inclusive advertising values', () => {
    expect(SOCIAL_PACKAGES.map(p => p.monthlyPrice)).toEqual([1500, 3000, 5000]);
    expect(MARKETING_PACKAGES.map(p => p.monthlyPrice)).toEqual([3000, 6000, 15000]);
    expect(MARKETING_PACKAGES.map(p => p.advertisingValue)).toEqual([1500, 3000, 10000]);
  });
  it('has no ad budget calculator (owner 2026-12-15: final inclusive package prices only)', () => {
    expect(Object.keys(catalog).sort()).toEqual(['MARKETING_PACKAGES', 'SOCIAL_PACKAGES']);
  });
});
