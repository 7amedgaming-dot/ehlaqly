import { describe, expect, it } from 'vitest';
import { flushSales, isOffline, queuedSales, queueSale } from './offline-sales';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }; };
const sale = (key: string, amount = 50) => ({ key, at: '2026-12-09T10:00:00Z', amount, args: { p_key: key, p_amount: amount } });

describe('offline quick sales (decision 24)', () => {
  it('keeps each account and shop apart and never queues one key twice', () => {
    const s = mem();
    queueSale(s, 'u1', 'shopA', sale('k-00000001'));
    queueSale(s, 'u1', 'shopA', sale('k-00000001', 70));
    queueSale(s, 'u2', 'shopA', sale('k-00000002'));
    expect(queuedSales(s, 'u1', 'shopA').map((x) => x.amount)).toEqual([70]);
    expect(queuedSales(s, 'u2', 'shopA')).toHaveLength(1);
    expect(queuedSales(s, 'u1', 'shopB')).toEqual([]);
  });

  it('sends in order, stops when the connection drops, and drops a refused sale', async () => {
    const s = mem();
    for (const k of ['k-00000001', 'k-00000002', 'k-00000003', 'k-00000004']) queueSale(s, 'u1', 'shop', sale(k));
    const seen: unknown[] = [];
    const r = await flushSales(s, 'u1', 'shop', async (a) => {
      seen.push(a.p_key);
      if (a.p_key === 'k-00000002') throw new Error('مش مسموح.');
      if (a.p_key === 'k-00000003') throw new TypeError('Failed to fetch');
    });
    expect(seen).toEqual(['k-00000001', 'k-00000002', 'k-00000003']);
    expect(r).toMatchObject({ sent: 1, left: 2 });
    expect(r.refused.map((x) => x.sale.key)).toEqual(['k-00000002']);
    expect(queuedSales(s, 'u1', 'shop').map((x) => x.key)).toEqual(['k-00000003', 'k-00000004']);
    // back online: the rest go, same keys (the server ignores a key it already has)
    const again = await flushSales(s, 'u1', 'shop', async () => null);
    expect(again).toMatchObject({ sent: 2, left: 0 });
    expect(s.m.size).toBe(0);
  });

  it('tells a lost connection from a refusal', () => {
    expect(isOffline(new TypeError('Failed to fetch'), true)).toBe(true);
    expect(isOffline(new Error('مش مسموح.'), true)).toBe(false);
    expect(isOffline(new Error('مش مسموح.'), false)).toBe(true);
  });
});
