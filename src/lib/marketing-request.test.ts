import { describe, expect, it } from 'vitest';
import { buildMarketingRequestQuote } from './marketing-request';

describe('marketing request quotes', () => {
  it('derives prices from the catalog and ignores submitted price and activation', () => {
    const q = buildMarketingRequestQuote({kind:'bundle',tier:'PRO',amountPiastres:1,status:'paid',active:true});
    expect(q).toEqual({kind:'bundle',packageKey:'PRO',currency:'EGP',amountPiastres:1500000,durationDays:30,estimateOnly:true});
    expect(buildMarketingRequestQuote({kind:'social',tier:'START'}).amountPiastres).toBe(150000);
  });
  it('recalculates Meta estimates and promotion terms', () => {
    expect(buildMarketingRequestQuote({kind:'meta',dailyEgp:250,days:7}).amountPiastres).toBe(236250);
    expect(buildMarketingRequestQuote({kind:'promotion',packageKey:'verified_pro'}).durationDays).toBe(14);
  });
  it('rejects malformed requests and unknown packages', () => {
    for (const x of [null, [], {}, {kind:'social',tier:'bad'}, {kind:'meta',dailyEgp:'250',days:7}, {kind:'meta',dailyEgp:250,days:0}, {kind:'promotion',packageKey:'bad'}]) {
      expect(() => buildMarketingRequestQuote(x)).toThrow(RangeError);
    }
  });
});
