import { describe, expect, it } from 'vitest';
import { findMore, moveMore, orderMore } from './more-order';
import { cleanPrefs } from './prefs';

const items = [{ k: 'queue', l: 'الدور' }, { k: 'report', l: 'التقارير' }, { k: 'invoices', l: 'الفواتير' }, { k: 'shop', l: 'إعدادات المحل' }];

describe('«المزيد» order and search (R8.1)', () => {
  it('keeps the default order when nothing is saved', () => {
    expect(orderMore(items, []).map((x) => x.k)).toEqual(['queue', 'report', 'invoices', 'shop']);
  });
  it('puts saved keys first and new ones after, in their default order', () => {
    expect(orderMore(items, ['shop', 'gone', 'report']).map((x) => x.k)).toEqual(['shop', 'report', 'queue', 'invoices']);
  });
  it('moves a key one step and stops at the ends', () => {
    expect(moveMore(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(moveMore(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(moveMore(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
  });
  it('finds by label, with Arabic spelling variants', () => {
    expect(findMore(items, 'اعدادات', (x) => x.l).map((x) => x.k)).toEqual(['shop']);
    expect(findMore(items, 'فاتوره', (x) => x.l)).toEqual([]);
    expect(findMore(items, 'فواتير', (x) => x.l).map((x) => x.k)).toEqual(['invoices']);
    expect(findMore(items, 'invoices', (x) => x.l).map((x) => x.k)).toEqual(['invoices']);
    expect(findMore(items, '  ', (x) => x.l)).toHaveLength(4);
  });
  it('prefs keep only short unique keys and a known tone', () => {
    const p = cleanPrefs({ more: ['shop', 'shop', 'BAD key', 5, 'report'], tone: 'siren' });
    expect(p.more).toEqual(['shop', 'report']);
    expect(p.tone).toBe('bell');
    expect(cleanPrefs({ tone: 'chime' }).tone).toBe('chime');
  });
});
