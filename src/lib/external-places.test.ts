import { expect, it } from 'vitest';
import { externalPlaces, nearbyDistanceKm, rankExternalPlaces } from './external-places';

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


it('keeps an attributed photo from the same place and optional opening hours', () => {
  const [shop] = externalPlaces([{ id: 'shop', displayName: { text: 'Barber' },
    location: { latitude: 30, longitude: 31 },
    photos: [{ name: 'places/unrelated/photos/ignore' }, { name: 'places/shop/photos/valid',
      authorAttributions: [{ displayName: 'Photographer', uri: 'https://example.com/author' }] }],
    regularOpeningHours: { weekdayDescriptions: ['Monday: 10 AM – 7 PM'] },
  }]);
  expect(shop).toMatchObject({ location: { latitude: 30, longitude: 31 }, hours: ['Monday: 10 AM – 7 PM'],
    photo: { name: 'places/shop/photos/valid', credits: [{ name: 'Photographer', url: 'https://example.com/author' }] } });
});

it('ranks nearby shops by coordinates and excludes out-of-radius or unknown positions', () => {
  const place = (id: string, latitude?: number) => ({ id, displayName: { text: id }, location: latitude === undefined ? undefined : { latitude, longitude: 31 } });
  const shops = externalPlaces([place('far', 30.1), place('middle', 30.006), place('near', 30.001), place('unknown')]);
  expect(rankExternalPlaces(shops, 30, 31, 1).map(p => p.id)).toEqual(['near', 'middle']);
  expect(nearbyDistanceKm(30, 31, { latitude: 30, longitude: 31 })).toBe(0);
  expect(nearbyDistanceKm(30, 31, { latitude: 30.001, longitude: 31 })).toBeCloseTo(0.111, 3);
});
