import { describe, expect, it } from 'vitest';
import { PROMOTION_PACKAGES, canPreviewPromotion } from './promotion-catalog';
describe('promotion catalog', () => {
  it('preserves approved prices and ad durations', () => {
    expect(PROMOTION_PACKAGES.map(p => p.price)).toEqual([200,1000,5000]);
    expect(PROMOTION_PACKAGES.map(p => p.adDays)).toEqual([0,14,30]);
    expect(PROMOTION_PACKAGES.map(p => p.scope)).toEqual(['none','local','egypt']);
    expect(PROMOTION_PACKAGES.slice(1).every(p => p.verificationDays === null)).toBe(true);
  });
  it('does not offer visibility to staff, system-only or iOS accounts', () => {
    expect(canPreviewPromotion(true,'pro',false)).toBe(true);
    expect(canPreviewPromotion(false,'pro',false)).toBe(false);
    expect(canPreviewPromotion(true,'system',false)).toBe(false);
    expect(canPreviewPromotion(true,'pro',true)).toBe(false);
  });
});
