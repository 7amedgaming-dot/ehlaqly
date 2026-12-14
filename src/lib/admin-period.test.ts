import { describe, expect, it } from 'vitest';
import { adminBucketLabel, adminPeriodDates, cairoToday } from './admin-period';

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

describe('Admin chart bucket labels (A3.10)', () => {
  it('labels days, weeks and months from a plain date without an invalid date', () => {
    expect(adminBucketLabel('2026-12-14', 'day', 'en')).toBe('Dec 14');
    expect(adminBucketLabel('2026-12-14', 'week', 'en')).toBe('Dec 14');
    expect(adminBucketLabel('2026-12-01', 'month', 'en')).toBe('Dec 2026');
    // the server may send a full timestamp; only its date part counts
    expect(adminBucketLabel('2026-12-14T00:00:00', 'day', 'en')).toBe('Dec 14');
    expect(adminBucketLabel('2026-12-14', 'day', 'ar-EG')).not.toMatch(/Invalid/);
    expect(adminBucketLabel('not a date', 'day', 'en')).toBe('not a date');
  });
});
