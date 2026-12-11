import { describe, expect, it } from 'vitest';
import { NO_FILTERS, activeFilterCount, cairoDow, filterShops, kmBetween, nearestShop, opensLabel, type FilterableShop } from './shop-filters';

const shop = (o: Partial<FilterableShop> & { name: string }): FilterableShop => ({
  area: '', distanceKm: 1, isOpen: true, freeChairs: 1, minPrice: 80, rating: 4, services: ['hair'], serviceNames: ['قص شعر'], ...o,
});
const view = { open: (s: FilterableShop) => s.isOpen, rating: (s: FilterableShop) => s.rating };
const names = (l: FilterableShop[]) => l.map((s) => s.name);

const list = [
  shop({ name: 'صالون أحمد', area: 'المعادي', distanceKm: 0.5, minPrice: 120, rating: 4.8, services: ['hair', 'beard'], serviceNames: ['قص شعر', 'دقن'] }),
  shop({ name: 'حلاق كريم', area: 'الدقي', distanceKm: 3, minPrice: 50, rating: 3.5, isOpen: false, freeChairs: 0 }),
  shop({ name: 'Barber Max', area: 'Zamalek', distanceKm: 8, minPrice: null, rating: null, services: ['kids'], serviceNames: ['حلاقة أطفال'] }),
];

describe('customer shop search and filters', () => {
  it('keeps nearest first with no filters', () => {
    expect(names(filterShops(list, NO_FILTERS, view))).toEqual(['صالون أحمد', 'حلاق كريم', 'Barber Max']);
  });

  it('searches the shop name, the area and the service names', () => {
    expect(names(filterShops(list, { ...NO_FILTERS, q: 'احمد' }, view))).toEqual(['صالون أحمد']);
    expect(names(filterShops(list, { ...NO_FILTERS, q: 'الدقى' }, view))).toEqual(['حلاق كريم']);
    expect(names(filterShops(list, { ...NO_FILTERS, q: 'اطفال' }, view))).toEqual(['Barber Max']);
    expect(names(filterShops(list, { ...NO_FILTERS, q: 'max' }, view))).toEqual(['Barber Max']);
  });

  it('filters by open now, distance, price, rating and service', () => {
    expect(names(filterShops(list, { ...NO_FILTERS, openNow: true }, view))).toEqual(['صالون أحمد', 'Barber Max']);
    expect(names(filterShops(list, { ...NO_FILTERS, maxKm: 5 }, view))).toEqual(['صالون أحمد', 'حلاق كريم']);
    // a shop without prices is left out once a price limit is set
    expect(names(filterShops(list, { ...NO_FILTERS, maxPrice: 100 }, view))).toEqual(['حلاق كريم']);
    expect(names(filterShops(list, { ...NO_FILTERS, minRating: 4 }, view))).toEqual(['صالون أحمد']);
    expect(names(filterShops(list, { ...NO_FILTERS, service: 'beard' }, view))).toEqual(['صالون أحمد']);
    expect(names(filterShops(list, { ...NO_FILTERS, freeChair: true }, view))).toEqual(['صالون أحمد', 'Barber Max']);
  });

  it('sorts by rating or price, keeping «everywhere» test shops first', () => {
    const all = [...list, shop({ name: 'تجربة', everywhere: true, distanceKm: 300, rating: 1, minPrice: 999 })];
    expect(names(filterShops(all, { ...NO_FILTERS, sort: 'top' }, view))).toEqual(['تجربة', 'حلاق كريم', 'صالون أحمد', 'Barber Max']);
    expect(names(filterShops(all, { ...NO_FILTERS, sort: 'cheap' }, view))).toEqual(['تجربة', 'حلاق كريم', 'صالون أحمد', 'Barber Max']);
    // the distance limit never hides an «everywhere» shop
    expect(names(filterShops(all, { ...NO_FILTERS, maxKm: 1 }, view))).toEqual(['تجربة', 'صالون أحمد']);
  });

  it('always sorts ascending and keeps unknown prices and ratings last', () => {
    expect(names(filterShops([...list].reverse(), NO_FILTERS, view))).toEqual(['صالون أحمد', 'حلاق كريم', 'Barber Max']);
    expect(names(filterShops(list, { ...NO_FILTERS, sort: 'top' }, view))).toEqual(['حلاق كريم', 'صالون أحمد', 'Barber Max']);
    expect(names(filterShops(list, { ...NO_FILTERS, sort: 'cheap' }, view))).toEqual(['حلاق كريم', 'صالون أحمد', 'Barber Max']);
    const chairs = [{ ...list[0], freeChairs: 3 }, list[1], list[2]];
    expect(names(filterShops(chairs, { ...NO_FILTERS, sort: 'chairs' }, view))).toEqual(['حلاق كريم', 'Barber Max', 'صالون أحمد']);
  });

  it('counts the filters that are on', () => {
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...NO_FILTERS, q: 'x', sort: 'top', openNow: true, service: 'hair', maxPrice: 100 })).toBe(3);
  });

  it('uses the configured featured order only when that sort is selected', () => {
    const ranked = [list[0], { ...list[1], featuredOrder: 12 }, { ...list[2], featuredOrder: 4 }];
    expect(names(filterShops(ranked, NO_FILTERS, view))).toEqual(names(list));
    expect(names(filterShops(ranked, { ...NO_FILTERS, sort: 'featured' }, view))).toEqual([list[2].name, list[1].name, list[0].name]);
  });
});

describe('closed shop opening time', () => {
  // 2026-12-01 is a Tuesday. 08:00 UTC = 10:00 in Cairo.
  const now = new Date('2026-12-01T08:00:00Z');
  it('says today, tomorrow or the weekday', () => {
    expect(opensLabel('2026-12-01T16:00:00Z', now)).toMatch(/^بيفتح النهارده الساعة/);
    expect(opensLabel('2026-12-02T08:00:00Z', now)).toMatch(/^بيفتح بكرة الساعة/);
    expect(opensLabel('2026-12-04T08:00:00Z', now)).toMatch(/^بيفتح الجمعة الساعة/);
    expect(opensLabel('2026-12-02T08:00:00Z', now, 'en')).toMatch(/^Opens tomorrow at/);
  });
  it('is empty without a time', () => {
    expect(opensLabel(null, now)).toBeNull();
    expect(opensLabel('nope', now)).toBeNull();
  });
});

describe('nearestShop («أقرب حلاق ليك», decision 80)', () => {
  it('picks the nearest open shop, then the nearest closed one, and puts test shops last', () => {
    const a = shop({ name: 'a', distanceKm: 0.5, isOpen: false });
    const b = shop({ name: 'b', distanceKm: 2 });
    const c = shop({ name: 'c', distanceKm: 1 });
    const t = shop({ name: 't', distanceKm: 0, everywhere: true });
    expect(nearestShop([b, a, c, t])?.name).toBe('c');
    expect(nearestShop([a, shop({ name: 'z', distanceKm: 3, isOpen: false })])?.name).toBe('a');
    expect(nearestShop([t, a])?.name).toBe('t');
    expect(nearestShop([])).toBeNull();
  });
  it('without a customer location nothing is «nearest», and no distance filter keeps a shop', () => {
    const x = shop({ name: 'x', distanceKm: null });
    expect(nearestShop([x])).toBeNull();
    expect(filterShops([x], { ...NO_FILTERS, maxKm: 5 }, { open: () => true, rating: () => null })).toEqual([]);
    expect(filterShops([x, shop({ name: 'y', distanceKm: null })], NO_FILTERS, { open: () => true, rating: () => null }).map((s) => s.name)).toEqual(['x', 'y']);
  });
});

describe('shop page helpers', () => {
  it('measures the distance between two points', () => {
    expect(kmBetween({ lat: 30.0444, lng: 31.2357 }, { lat: 30.0444, lng: 31.2357 })).toBe(0);
    const d = kmBetween({ lat: 30.0444, lng: 31.2357 }, { lat: 30.0626, lng: 31.2497 });   // Tahrir → Ramses, ~2.4 km
    expect(d).toBeGreaterThan(2.2);
    expect(d).toBeLessThan(2.6);
  });
  it('reads the weekday in Cairo, not the device time zone', () => {
    expect(cairoDow(new Date('2026-12-06T23:30:00Z'))).toBe(1);   // Sunday 23:30 UTC = Monday 01:30 in Cairo
    expect(cairoDow(new Date('2026-12-07T10:00:00Z'))).toBe(1);
  });
});
