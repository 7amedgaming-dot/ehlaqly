import { describe, expect, it } from 'vitest';
import { reportInsights } from './report-insights';

describe('reportInsights', () => {
  it('suggests sharing the booking link when customers have no app bookings', () => {
    expect(reportInsights({ customers: 8, app_bookings: 0, no_shows: 0 })).toEqual([
      { kind: 'share-booking-link', value: 8 },
    ]);
  });

  it('uses observed app booking and no-show counts', () => {
    expect(reportInsights({ customers: 12, app_bookings: 4, no_shows: 2 })).toEqual([
      { kind: 'share-booking-results', value: 4 },
      { kind: 'review-no-shows', value: 2 },
    ]);
  });

  it('returns no prompts for an empty period', () => {
    expect(reportInsights({ customers: 0, app_bookings: 0, no_shows: 0 })).toEqual([]);
  });
});
