import { describe, expect, it } from 'vitest';
import { PLAN_COPY } from './catalog';
import { cheapestMonthly, launchOffer, ticketsText, type PublicPlan } from './plans';
import { uiLocale } from './i18n';

const plan = (over: Partial<PublicPlan> = {}): PublicPlan => ({
  key: 'start', name: 'محل بسيط', tier: 3, mode: 'simple', monthly_tickets: 500,
  month: { egp: 500, intro_egp: 250, intro_pct: 50 }, year: { egp: 5000, intro_egp: null, intro_pct: 0 }, ...over,
});

describe('plan wording from the database values', () => {
  it('launch offer follows the plan\'s own discount', () => {
    const egp250 = (250).toLocaleString(uiLocale());
    expect(launchOffer(plan())).toBe(`أول شهر ببلاش، والتاني بـ ${egp250} جنيه`);
    // V2 tiered discount: the card shows 450 and the first paid month is 250, so the line says the amount, not «half».
    expect(launchOffer(plan({ month: { egp: 450, intro_egp: 250, intro_pct: 50, list_egp: 500, list_pct: 10 } })))
      .toBe(`أول شهر ببلاش، والتاني بـ ${egp250} جنيه`);
    expect(launchOffer(plan({ month: { egp: 500, intro_egp: null, intro_pct: 0 } }))).toBe('أول شهر ببلاش');
  });
  it('has wording for every V2 key, using the approved inherited feature families', () => {
    expect(PLAN_COPY.startup).toEqual(PLAN_COPY.start);
    expect(PLAN_COPY.plus).toEqual(PLAN_COPY.pro);
    expect(Object.keys(PLAN_COPY)).toHaveLength(6);
  });
  it('limits and the cheapest price', () => {
    expect(ticketsText(plan({ monthly_tickets: null }))).toBe('عملاء من غير حد');
    expect(ticketsText(plan({ monthly_tickets: null }), 'تذكرة')).toBe('تذاكر من غير حد');
    expect(cheapestMonthly([plan(), plan({ key: 'pro', month: { egp: 1000, intro_egp: 500, intro_pct: 50 } })])).toBe(500);
    expect(cheapestMonthly([])).toBeNull();
  });
});
