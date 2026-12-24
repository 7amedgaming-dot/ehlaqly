import { describe, expect, it } from 'vitest';
import { FEATURE_ROWS, deskAllows, deskNav, deskStart, hasFeature, hasMarketplace, pinNav, wantsShopInfo } from './desk-access';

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
    expect(keys('startup', 'simple')).toEqual(keys('start', 'simple'));
  });
  it('Pro and Business: الطلبات — الدور — بيع — سيستم المحل — المزيد', () => {
    expect(keys('pro', 'system')).toEqual(['الطلبات', 'الدور', 'بيع', 'سيستم المحل', 'المزيد']);
    expect(keys('plus', 'system')).toEqual(keys('pro', 'system'));
    expect(keys('chain', 'system')).toEqual(['الطلبات', 'الدور', 'بيع', 'سيستم المحل', 'المزيد']);
  });
  it('opens Basic on requests, System on the system, Pro / Business on the last allowed page', () => {
    const all = () => true;
    expect(deskStart('start', 'simple', 'pos', (k) => k !== 'pos')).toBe('requests');
    expect(deskStart('system', 'system', 'pos', all)).toBe('dash');
    expect(deskStart('pro', 'system', 'pos', all)).toBe('pos');
    expect(deskStart('chain', 'system', null, all)).toBe('dash');
    expect(deskStart('pro', 'system', 'custom', (k) => k !== 'custom')).toBe('requests');
    expect(deskStart('pro', 'system', 'more', all)).toBe('requests');
    expect(deskStart('plus', 'system', 'more', all)).toBe('requests');
    expect(deskStart('startup', 'simple', null, all)).toBe('requests');
    expect(deskStart('start', 'simple', 'log', all)).toBe('log');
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
  it('System Only hides customer-marketplace features from live server features or plan fallback', () => {
    expect(hasMarketplace('system', system)).toBe(false);
    expect(hasMarketplace('system', null)).toBe(false);
    expect(hasMarketplace('system', ['requests', 'pos'])).toBe(false);
    expect(hasMarketplace('start', basic)).toBe(true);
    expect(hasMarketplace('pro', ['requests', 'pos'])).toBe(true);
    expect(hasMarketplace('pro', ['pos'])).toBe(false);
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

/**
 * Ehlaqly 2.0 decision 4: one desk per plan, from the approved matrix (EHLAQLY_V2_MASTER_PLAN «الصلاحيات المعتمدة»).
 * The feature lists are the ones in the plans table (db.billing.test.ts checks the table matches them).
 */
const PLAN_FEATURES: Record<string, string[]> = {
  start: ['requests', 'stats'],
  pro: ['requests', 'stats', 'auto_accept', 'pos', 'queue', 'accounts', 'reports', 'money', 'staff', 'stock', 'customers'],
  chain: ['requests', 'stats', 'auto_accept', 'pos', 'queue', 'accounts', 'reports', 'money', 'staff', 'stock', 'customers', 'custom', 'branches'],
  system: ['pos', 'queue', 'accounts', 'reports', 'money', 'staff', 'stock', 'customers'],
};
describe('the four plans match the approved matrix (decision 4)', () => {
  const MODE: Record<string, [string, number]> = { start: ['simple', 3], pro: ['system', 2], chain: ['system', 1], system: ['system', 2] };
  const can = (plan: string, k: Parameters<typeof deskAllows>[2]) => deskAllows(MODE[plan][0], MODE[plan][1], k, PLAN_FEATURES[plan]);
  // matrix rows → desk sections: bookings, queue, shop system, sales, accounts and reports, staff (inside accounts), stock
  const rows: [string, Parameters<typeof deskAllows>[2][], Record<string, boolean>][] = [
    ['استقبال الحجوزات', ['requests', 'log'], { start: true, pro: true, chain: true, system: false }],
    ['الدور', ['queue'], { start: false, pro: true, chain: true, system: true }],
    ['المبيعات والفواتير', ['pos', 'invoices'], { start: false, pro: true, chain: true, system: true }],
    ['الحسابات والتقارير', ['accounts', 'report'], { start: false, pro: true, chain: true, system: true }],
    ['المخزون', ['products', 'drinks'], { start: false, pro: true, chain: true, system: true }],
    ['تخصيص المحل (Business)', ['custom'], { start: false, pro: false, chain: true, system: false }],
  ];
  for (const [label, sections, want] of rows) {
    it(label, () => {
      for (const plan of Object.keys(want)) for (const k of sections) expect([plan, k, can(plan, k)]).toEqual([plan, k, want[plan]]);
    });
  }
  it('branches only on Business; the shop page and services on every plan', () => {
    expect(Object.keys(PLAN_FEATURES).filter((p) => PLAN_FEATURES[p].includes('branches'))).toEqual(['chain']);
    for (const plan of Object.keys(PLAN_FEATURES)) for (const k of ['shop', 'services'] as const) expect(can(plan, k)).toBe(true);
  });
  it('a pinned section or favorite the plan lacks never shows (Basic keeps its own bar)', () => {
    const base = deskNav('start', 'simple', false);
    const catalog = [{ k: 'accounts', label: 'الحسابات', icon: 'wallet' }, { k: 'pos', label: 'بيع', icon: 'receipt' }];
    expect(pinNav(base, ['pos', 'accounts'], catalog, (k) => can('start', k as Parameters<typeof deskAllows>[2]))).toEqual(base);
    const pro = deskNav('pro', 'system', true);
    expect(pinNav(pro, ['accounts', 'custom'], catalog, (k) => can('pro', k as Parameters<typeof deskAllows>[2])).map((i) => i.k)).toEqual(['accounts', 'more']);
  });
});

describe('direct shop-details link', () => {
  it('opens only the fixed shop target for an allowed owner', () => {
    expect(wantsShopInfo('?tab=shop', true, true)).toBe(true);
    expect(wantsShopInfo('?utm_source=whatsapp&tab=shop', true, true)).toBe(true);
    expect(wantsShopInfo('?tab=shop', false, true)).toBe(false);
    expect(wantsShopInfo('?tab=shop', true, false)).toBe(false);
    expect(wantsShopInfo('?tab=accounts', true, true)).toBe(false);
    expect(wantsShopInfo('', true, true)).toBe(false);
  });
});
