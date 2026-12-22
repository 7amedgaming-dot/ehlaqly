import { describe, expect, it } from 'vitest';
import { MAX_PEOPLE } from './catalog';
import { againParam, parseAgain, rebookLink, usualBarber, usualLink } from './rebook';

describe('re-book link', () => {
  it('carries only the people and their services, never a price', () => {
    expect(againParam([['hair', 'beard'], ['kids']])).toBe('hair.beard~kids');
    expect(rebookLink('salon-1', [['hair', 'beard'], ['kids']])).toBe('/s/salon-1?again=hair.beard~kids#book');
    expect(rebookLink('salon-1', [[]])).toBe('/s/salon-1#book');
  });

  it('drops services the shop no longer offers and odd keys', () => {
    expect(parseAgain('hair.beard~kids', ['hair', 'kids'])).toEqual([['hair'], ['kids']]);
    expect(parseAgain('hair.hair~x;drop', ['hair'])).toEqual([['hair'], []]);
    expect(parseAgain('color', ['hair'])).toBeNull();
    expect(parseAgain(null, ['hair'])).toBeNull();
  });

  it('keeps a service the shop added itself', () => {
    const link = againParam([['hair', 'c8700542b:تحديد'], ['cff1dd50d:حمام كريم']]);
    expect(link).toBe('hair.c8700542b~cff1dd50d');
    expect(parseAgain(link, ['hair', 'c8700542b:تحديد', 'cff1dd50d:حمام كريم'])).toEqual([['hair', 'c8700542b:تحديد'], ['cff1dd50d:حمام كريم']]);
    expect(parseAgain(link, ['hair'])).toEqual([['hair'], []]);
  });

  it('never opens more people than a booking allows', () => {
    const many = Array.from({ length: MAX_PEOPLE + 3 }, () => 'hair').join('~');
    expect(parseAgain(many, ['hair'])).toHaveLength(MAX_PEOPLE);
  });
});

describe('usualBarber (decision 85)', () => {
  const v = (slug: string, id: string | null, at: string, tab = 'completed') =>
    ({ slug, shop: slug, tab, barber: id ? 'حلاق ' + id : null, barber_id: id, finished_at: at, services: [['hair']] });
  it('picks the barber with the most finished visits, the latest visit on a tie', () => {
    expect(usualBarber([v('a', 'x', '2026-11-01'), v('a', 'y', '2026-12-01'), v('a', 'x', '2026-10-01')])).toMatchObject({ barber_id: 'x', visits: 2, finished_at: '2026-11-01' });
    expect(usualBarber([v('a', 'x', '2026-11-01'), v('b', 'y', '2026-12-01')])).toMatchObject({ barber_id: 'y', visits: 1 });
  });
  it('ignores visits not finished or with no barber', () => {
    expect(usualBarber([v('a', 'x', '2026-11-01', 'cancelled'), v('a', null, '2026-12-01')])).toBeNull();
  });
  it('links to the shop with the barber and the same services', () => {
    expect(usualLink('salon', 'abc', [['hair', 'beard']])).toBe('/s/salon?again=hair.beard&barber=abc#book');
    expect(usualLink('salon', 'abc', [[]])).toBe('/s/salon?barber=abc#book');
  });
});
