export type ReportPeople = { customers: number; app_bookings: number; no_shows: number };
export type ReportInsight =
  | { kind: 'share-booking-link'; value: number }
  | { kind: 'review-no-shows'; value: number }
  | { kind: 'share-booking-results'; value: number };

/** Deterministic prompts from the report's already-authorized, period-scoped data. */
export function reportInsights(people: ReportPeople): ReportInsight[] {
  const insights: ReportInsight[] = [];
  if (people.customers > 0 && people.app_bookings === 0) insights.push({ kind: 'share-booking-link', value: people.customers });
  else if (people.app_bookings > 0) insights.push({ kind: 'share-booking-results', value: people.app_bookings });
  if (people.no_shows > 0) insights.push({ kind: 'review-no-shows', value: people.no_shows });
  return insights;
}
