import { expect, it } from 'vitest';
import { dailyShareUrl, timeFromInput } from './daily-tools';

it('shows the chosen wall-clock time and rejects bad input', () => {
  expect(timeFromInput('20:00', 'en')).toBe('8:00 PM');
  expect(timeFromInput('25:00', 'en')).toBeNull();
});

it('shares only the summary lines without addressing a recipient', () => {
  const url = new URL(dailyShareUrl('المحل', ['٣ زباين', '١٢٠ جنيه']));
  expect(url.origin + url.pathname).toBe('https://wa.me/');
  expect(url.searchParams.get('text')).toBe('المحل\n٣ زباين\n١٢٠ جنيه');
});
