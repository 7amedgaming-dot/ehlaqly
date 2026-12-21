import { expect, it } from 'vitest';
import { offlineNearby } from './nearby-cache';

it('keeps first-party shop data offline without retaining linked place data or modifying live results', () => {
  const page = { total: 2, shops: [
    { name: 'Shop', rating: 4, placeId: 'provider-id', google: { rating: 5, photoAuthor: { name: 'Provider' } } },
    { name: 'Local', google: null },
  ] };
  const cached = offlineNearby(page);
  expect(cached).toEqual({ total: 2, shops: [
    { name: 'Shop', rating: 4, placeId: null, google: null },
    { name: 'Local', google: null, placeId: null },
  ] });
  expect(offlineNearby(cached)).toEqual(cached);
  expect(page.shops[0].google?.rating).toBe(5);
  expect(page.shops[0].placeId).toBe('provider-id');
});
