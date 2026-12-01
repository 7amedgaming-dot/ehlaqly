import { describe, expect, it } from 'vitest';
import { MAX_PEOPLE } from './catalog';
import { againParam, parseAgain, rebookLink } from './rebook';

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

  it('never opens more people than a booking allows', () => {
    const many = Array.from({ length: MAX_PEOPLE + 3 }, () => 'hair').join('~');
    expect(parseAgain(many, ['hair'])).toHaveLength(MAX_PEOPLE);
  });
});
