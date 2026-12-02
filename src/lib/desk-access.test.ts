import { describe, expect, it } from 'vitest';
import { FEATURE_ROWS, deskAllows, deskNav, deskStart, hasFeature, pinNav } from './desk-access';

describe('desk access per kind of shop', () => {
  it('«محل بسيط» opens requests, numbers and the shop page only', () => {
    expect(deskAllows('simple', 3, 'requests')).toBe(true);
    expect(deskAllows('simple', 3, 'pos')).toBe(false);
    expect(deskAllows('simple', 3, 'queue')).toBe(false);
  });
  it('customizing is only for «محل كبير»', () => {
    expect(deskAllows('system', 2, 'custom')).toBe(false);
    expect(deskAllows('system', 1, 'custom')).toBe(true);
  });
  it('the comparison table follows the same rules', () => {
    const row = FEATURE_ROWS.find((r) => r.needs.includes('pos'))!;
    expect(hasFeature('simple', 3, row.needs)).toBe(false);
    expect(hasFeature('system', 2, row.needs)).toBe(true);
    expect(FEATURE_ROWS.length).toBeGreaterThanOrEqual(6);
  });
});

describe('desk bottom bar and start page per plan (master plan §6–§7)', () => {
  const keys = (plan: string, mode: string, queue = true) => deskNav(plan, mode, queue).map((i) => i.label);
  it('System: السيستم — بيع — المزيد (right to left)', () => {
    expect(keys('system', 'system')).toEqual(['السيستم', 'بيع', 'المزيد']);
  });
  it('Basic: الطلبات — سجل الطلبات — المزيد', () => {
    expect(keys('start', 'simple')).toEqual(['الطلبات', 'سجل الطلبات', 'المزيد']);
  });
  it('Pro and Business: الطلبات — الدور — بيع — سيستم المحل — المزيد', () => {
    expect(keys('pro', 'system')).toEqual(['الطلبات', 'الدور', 'بيع', 'سيستم المحل', 'المزيد']);
    expect(keys('chain', 'system')).toEqual(['الطلبات', 'الدور', 'بيع', 'سيستم المحل', 'المزيد']);
  });
  it('opens Basic on requests, System on the system, Pro / Business on the last allowed page', () => {
    const all = () => true;
    expect(deskStart('start', 'simple', 'pos', all)).toBe('requests');
    expect(deskStart('system', 'system', 'pos', all)).toBe('dash');
    expect(deskStart('pro', 'system', 'pos', all)).toBe('pos');
    expect(deskStart('chain', 'system', null, all)).toBe('dash');
    expect(deskStart('pro', 'system', 'custom', (k) => k !== 'custom')).toBe('dash');
    expect(deskStart('pro', 'system', 'more', all)).toBe('dash');
  });
});

describe('desk sections follow the plan feature list (R5.8)', () => {
  const basic = ['requests', 'stats'];
  const system = ['pos', 'queue', 'accounts', 'reports', 'money', 'staff', 'stock', 'customers'];
  it('Basic opens requests, its log, numbers, services and the shop page only', () => {
    for (const k of ['requests', 'log', 'stats', 'shop', 'services'] as const) expect(deskAllows('simple', 3, k, basic)).toBe(true);
    for (const k of ['pos', 'queue', 'accounts', 'products', 'customers', 'custom'] as const) expect(deskAllows('simple', 3, k, basic)).toBe(false);
  });
  it('System has the internal desk but no platform requests', () => {
    expect(deskAllows('system', 2, 'pos', system)).toBe(true);
    expect(deskAllows('system', 2, 'requests', system)).toBe(false);
  });
  it('an admin change to the list wins over the old tier rule', () => {
    expect(deskAllows('system', 2, 'custom', ['custom'])).toBe(true);
    expect(deskAllows('system', 1, 'custom', [])).toBe(false);
    const row = FEATURE_ROWS.find((r) => r.needs.includes('pos'))!;
    expect(hasFeature('system', 2, row.needs, basic)).toBe(false);
  });
});

describe('a person own bottom bar (R8.6)', () => {
  const base = deskNav('pro', 'system', true);
  const catalog = [{ k: 'accounts', label: 'الحسابات', icon: 'wallet' }, { k: 'stock', label: 'المخزون', icon: 'store' }];
  it('keeps the plan bar when nothing is pinned or nothing pinned is allowed', () => {
    expect(pinNav(base, [], catalog, () => true)).toEqual(base);
    expect(pinNav(base, ['accounts'], catalog, () => false)).toEqual(base);
  });
  it('shows the pinned sections in order, at most 4, unique, then «المزيد»', () => {
    const bar = pinNav(base, ['accounts', 'pos', 'accounts', 'nope', 'requests', 'queue', 'dash'], catalog, () => true);
    expect(bar.map((i) => i.k)).toEqual(['accounts', 'pos', 'requests', 'queue', 'more']);
    expect(pinNav(base, ['stock', 'accounts'], catalog, (k) => k !== 'stock').map((i) => i.k)).toEqual(['accounts', 'more']);
  });
});
