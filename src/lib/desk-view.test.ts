import { describe, expect, it } from 'vitest';
import { resolveView, splitSections, term } from './desk-view';

describe('simple / full desk view (decisions 11, 12, 31)', () => {
  it('a personal choice wins; auto follows the shop; an unknown shop default is simple', () => {
    expect(resolveView('full', 'easy')).toBe('full');
    expect(resolveView('easy', 'full')).toBe('easy');
    expect(resolveView('auto', 'full')).toBe('full');
    expect(resolveView('auto', 'easy')).toBe('easy');
    expect(resolveView('auto', null)).toBe('easy');
  });
  it('simple shows the core sections first and keeps the rest one tap away; full shows all', () => {
    const items = [{ k: 'pos' }, { k: 'report' }, { k: 'services' }, { k: 'custom' }];
    expect(splitSections(items, 'easy')).toEqual({ first: [{ k: 'pos' }, { k: 'services' }], rest: [{ k: 'report' }, { k: 'custom' }] });
    expect(splitSections(items, 'full')).toEqual({ first: items, rest: [] });
  });
  it('plain words in simple, the accountant words in full', () => {
    expect(term('easy', 'net')).toBe('اللي كسبته بجد');
    expect(term('full', 'net')).toBe('صافي الربح');
  });
});
