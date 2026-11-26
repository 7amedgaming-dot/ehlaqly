export function timeFromInput(value: string, lang: 'ar' | 'en') {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return new Date('2000-01-01T' + value + 'Z').toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'en-US', {
    hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
  });
}

export const dailyShareUrl = (name: string, rows: string[]) =>
  'https://wa.me/?text=' + encodeURIComponent([name, ...rows].join('\n'));
