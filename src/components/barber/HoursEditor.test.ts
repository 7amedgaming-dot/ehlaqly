import { describe, expect, it } from 'vitest';
import { hourWords, hoursError, weekText, type DayHours } from './HoursEditor';

const week = (f: (d: number) => Partial<DayHours> = () => ({})): DayHours[] =>
  [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dow: d, opens: '12:00', closes: '02:00', closed: false, ...f(d) }));

describe('hours in Egyptian words (same as shop_hours_text in SQL)', () => {
  it('reads times the Egyptian way', () => {
    expect(hourWords('00:00')).toBe('١٢ بالليل');
    expect(hourWords('13:30')).toBe('١:٣٠ الضهر');
    expect(hourWords('09:00')).toBe('٩ الصبح');
    expect(hourWords('17:00')).toBe('٥ العصر');
  });
  it('groups the week, Saturday first', () => {
    expect(weekText(week())).toBe('كل يوم ١٢ الضهر – ٢ بالليل');
    expect(weekText(week((d) => (d === 5 ? { closed: true } : {})))).toBe('السبت لـ الخميس: ١٢ الضهر – ٢ بالليل · الجمعة: مقفول');
  });
  it('names the day in an error', () => {
    expect(hoursError(week((d) => (d === 4 ? { opens: '10:00', closes: '10:00' } : {})))).toMatch(/الخميس/);
    expect(hoursError(week())).toBeNull();
  });
});
