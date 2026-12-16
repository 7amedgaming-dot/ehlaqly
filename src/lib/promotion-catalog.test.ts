import { describe, expect, it } from 'vitest';
import { promotionState, scopeText, canPreviewPromotion } from './promotion-catalog';
describe('promotion catalog', () => {
  it('uses durations supplied by the server and translates the review state', () => {
    const offer = {code:'test',price:1,ad_days:7,badge_days:2,scope:'governorate' as const};
    expect(scopeText(offer,true)).toBe('Shop governorate · 7 days');
    expect(scopeText({...offer,scope:'none'},false)).toBe('بدون إعلان');
    expect(promotionState('proof',true)).toBe('Transfer review');
  });
  it('does not offer visibility to staff, system-only or iOS accounts', () => {
    expect(canPreviewPromotion(true,'pro',false)).toBe(true);
    expect(canPreviewPromotion(false,'pro',false)).toBe(false);
    expect(canPreviewPromotion(true,'system',false)).toBe(false);
    expect(canPreviewPromotion(true,'pro',true)).toBe(false);
  });
});
