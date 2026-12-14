import { describe, expect, it } from 'vitest';
import { adminPeriodDates, cairoToday } from './admin-period';

describe('Admin statistics calendar periods (A3.9)', () => {
  it('uses Cairo calendar date rather than UTC date', () => {
    expect(cairoToday(new Date('2026-12-14T22:30:00.000Z'))).toBe('2026-12-15');
  });

  it('resolves the requested presets as inclusive calendar dates', () => {
    const today = '2026-12-14';
    expect(adminPeriodDates('today', today)).toEqual([today, today]);
    expect(adminPeriodDates('yesterday', today)).toEqual(['2026-12-13', '2026-12-13']);
    expect(adminPeriodDates('7', today)).toEqual(['2026-12-08', today]);
    expect(adminPeriodDates('14', today)).toEqual(['2026-12-01', today]);
    expect(adminPeriodDates('30', today)).toEqual(['2026-11-15', today]);
    expect(adminPeriodDates('3m', today)).toEqual(['2026-10-01', today]);
    expect(adminPeriodDates('6m', today)).toEqual(['2026-07-01', today]);
    expect(adminPeriodDates('year', today)).toEqual(['2026-01-01', today]);
    expect(adminPeriodDates('all', today)).toEqual(['1900-01-01', today]);
  });
});
