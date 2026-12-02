import { expect, it } from 'vitest';
import { externalPlaces } from './external-places';

it('keeps one real business per Place ID and leaves missing facts empty', () => {
  const first = { id: 'A', displayName: { text: 'Barber' } };
  const list = externalPlaces([first, first, {}, { ...first, id: 'B', businessStatus: 'CLOSED_PERMANENTLY' },
    { ...first, id: 'C', rating: 9, internationalPhoneNumber: 'invalid' }]);
  expect(list.map((p) => p.id)).toEqual(['A', 'C']);
  expect(list.every((p) => p.phone === null && p.rating === null && p.address === null)).toBe(true);
});

it('retains valid contact and attribution', () => {
  expect(externalPlaces([{ id: 'C', displayName: { text: 'Barber' }, rating: 4.5, userRatingCount: 3,
    internationalPhoneNumber: '+20 101 234 5678', attributions: [{ provider: 'Provider', providerUri: 'https://example.com' }] }])[0])
    .toMatchObject({ phone: '+201012345678', rating: 4.5, ratingCount: 3, attributions: [{ name: 'Provider', url: 'https://example.com' }] });
});
