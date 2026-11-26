import { expect, it } from 'vitest';
import { shopShareUrl } from './share-shop';

it('preserves Arabic prices, hours and the shop URL without selecting a recipient', () => {
  const lines = ['محل النور', 'حلاقة · ٧٠ جنيه', 'السبت ١٢ الضهر – ١١ بالليل', 'https://ehlaqly.com/s/nour'];
  const url = new URL(shopShareUrl(lines));
  expect(url.origin + url.pathname).toBe('https://wa.me/');
  expect(url.searchParams.get('text')).toBe(lines.join('\n'));
});
