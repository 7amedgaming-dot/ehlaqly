/** Calendar ranges for the Admin dashboard use Cairo's local date, regardless of device timezone. */
export function cairoToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

const dateShift = (iso: string, amount: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + amount);
  return d.toISOString().slice(0, 10);
};

export function adminPeriodDates(preset: string, today: string): [string, string] {
  if (preset === 'today') return [today, today];
  if (preset === 'yesterday') { const d = dateShift(today, -1); return [d, d]; }
  if (preset === 'all') return ['1900-01-01', today];
  if (preset === 'custom') return [today, today];
  const dayCount = Number(preset);
  if (dayCount) return [dateShift(today, 1 - dayCount), today];
  if (preset === 'year') return [`${today.slice(0, 4)}-01-01`, today];
  const months = preset === '3m' ? 2 : 5;
  const start = new Date(Date.UTC(new Date(`${today}T00:00:00Z`).getUTCFullYear(), new Date(`${today}T00:00:00Z`).getUTCMonth() - months, 1));
  return [start.toISOString().slice(0, 10), today];
}

export type AdminBucket = 'day' | 'week' | 'month';

/** Chart label for one bucket of `admin_stats(date,date)`. `iso` is a plain calendar date (YYYY-MM-DD), read in UTC so the
 * device time zone never moves it a day. */
export function adminBucketLabel(iso: string, bucket: AdminBucket, locale: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  if (bucket === 'month') return d.toLocaleDateString(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
}
