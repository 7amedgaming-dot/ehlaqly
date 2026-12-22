import { describe, expect, it } from 'vitest';
import { PLAN_COPY } from './catalog';
import { cheapestMonthly, launchOffer, offerText, suggestPlan, ticketsText, type PublicPlan } from './plans';

const plan = (over: Partial<PublicPlan> = {}): PublicPlan => ({
  key: 'start', name: 'محل بسيط', tier: 3, mode: 'simple', monthly_tickets: 500,
  month: { egp: 500, intro_egp: 250, intro_pct: 50 }, year: { egp: 5000, intro_egp: null, intro_pct: 0 }, ...over,
});

describe('plan wording from the database values', () => {
  const week = { days: 7 }, launch = { days: 7, until: '2027-02-01', last_day: '2026-12-30' };
  const system = plan({ key: 'system', trial: week, month: { egp: 150, intro_egp: null, intro_pct: 0 } });
  it('one plan: the free period, then the first paid month in pounds', () => {
    expect(launchOffer(plan({ trial: week }), 'en-GB')).toBe('7 days free, first paid month EGP 250');
    expect(launchOffer(plan({ trial: week }), 'ar-EG')).toBe('٧ أيام ببلاش، وأول شهر مدفوع بـ ٢٥٠ جنيه');
    expect(launchOffer(plan({ trial: launch }), 'en-GB')).toBe('Free until 1 February 2027, first paid month EGP 250');
    expect(launchOffer(system, 'en-GB')).toBe('7 days free');   // no discount on System
    expect(launchOffer(plan({ trial: null, month: { egp: 500, intro_egp: null, intro_pct: 0 } }))).toBe('');   // already used
  });
  it('the offer line changes with the database answer, never with a date in the code', () => {
    expect(offerText([system, plan({ trial: launch })], 'en-GB')?.title).toBe('Register your shop by 30 December 2026 and use Ehlaqly free until 1 February 2027');
    expect(offerText([system, plan({ trial: week })], 'ar-EG')?.title).toBe('جرّب إحلقلي ٧ أيام مجانًا، ووفّر ٥٠% على أول شهر اشتراك!');
    expect(offerText([system, plan({ trial: week })], 'ar-EG')?.note).toContain('System Only مش داخلة في الخصم');
    expect(offerText([system], 'ar-EG')).toBeNull();
    expect(offerText([plan({ trial: null })], 'ar-EG')).toBeNull();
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

describe('suggestPlan (landing LP3-04)', () => {
  const q = (egp: number) => ({ month: { egp }, year: { egp: egp * 10 } }) as Pick<PublicPlan, 'month' | 'year'>;
  // the live shape on 2026-12-18: limits come from the plans table, never from the UI
  const plans = [
    { key: 'system', name: 'سيستم', tier: 3, mode: 'system', public_listing: false, monthly_tickets: null, max_staff: 20, max_chairs: 20, ...q(150) },
    { key: 'startup', name: 'ستارت أب', tier: 3, mode: 'simple', monthly_tickets: 30, max_staff: 2, ...q(300) },
    { key: 'start', name: 'الأساسي', tier: 3, mode: 'simple', monthly_tickets: 100, max_staff: 5, ...q(450) },
    { key: 'pro', name: 'الاحترافي', tier: 2, mode: 'system', monthly_tickets: 1000, max_staff: 15, max_chairs: 15, ...q(1600) },
    { key: 'hidden', name: 'مخفي', tier: 2, mode: 'system', signup_hidden: true, monthly_tickets: 1000, max_staff: 15, max_chairs: 15, ...q(900) },
    { key: 'chain', name: 'بيزنس', tier: 1, mode: 'system', monthly_tickets: 1000, max_staff: 50, max_chairs: 50, ...q(3750) },
  ] as unknown as PublicPlan[];
  it('picks the cheapest listed plan that fits the chairs', () => {
    expect([1, 2, 3, 5, 6, 15, 16, 50].map((n) => suggestPlan(plans, n)?.key))
      .toEqual(['startup', 'startup', 'start', 'start', 'pro', 'pro', 'chain', 'chain']);
  });
  it('suggests nothing past every limit or for a bad answer', () => {
    for (const n of [51, 0, -1, 1.5, NaN]) expect(suggestPlan(plans, n)).toBeNull();
  });
});
