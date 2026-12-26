import { describe, expect, it } from 'vitest';
import { flushSales, isOffline, queuedSales, queueSale, salesToReview } from './offline-sales';
import { AppError, isRefusal, toAppError } from './errors';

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

  it('sends in order, stops when the connection drops, and moves a refused sale to review', async () => {
    const s = mem();
    for (const k of ['k-00000001', 'k-00000002', 'k-00000003', 'k-00000004']) queueSale(s, 'u1', 'shop', sale(k));
    const seen: unknown[] = [];
    const r = await flushSales(s, 'u1', 'shop', async (a) => {
      seen.push(a.p_key);
      if (a.p_key === 'k-00000002') throw toAppError({ message: 'مش مسموح.', hint: 'not_allowed', code: 'P0001' });
      if (a.p_key === 'k-00000003') throw new TypeError('Failed to fetch');
    }, isRefusal);
    expect(seen).toEqual(['k-00000001', 'k-00000002', 'k-00000003']);
    expect(r).toMatchObject({ sent: 1, left: 2 });
    expect(r.refused.map((x) => x.sale.key)).toEqual(['k-00000002']);
    expect(salesToReview(s, 'u1', 'shop').map((x) => x.sale.key)).toEqual(['k-00000002']);
    expect(queuedSales(s, 'u1', 'shop').map((x) => x.key)).toEqual(['k-00000003', 'k-00000004']);
    // back online: the rest go, same keys (the server ignores a key it already has)
    const again = await flushSales(s, 'u1', 'shop', async () => null, isRefusal);
    expect(again).toMatchObject({ sent: 2, left: 0 });
    expect(s.m.size).toBe(1);   // only the review list is left
  });

  it('a refusal without a code (most of pos_sell) does not hold back the sales after it', async () => {
    const s = mem();
    for (const k of ['k-00000001', 'k-00000002']) queueSale(s, 'u1', 'shop', sale(k));
    const r = await flushSales(s, 'u1', 'shop', async (a) => {
      if (a.p_key === 'k-00000001') throw toAppError({ message: 'الآجل مقفول في المحل. صاحب المحل يفتحه من «الحسابات».', code: 'P0001' });
    }, isRefusal);
    expect(r).toMatchObject({ sent: 1, left: 0 });
    expect(salesToReview(s, 'u1', 'shop').map((x) => x.sale.key)).toEqual(['k-00000001']);
  });

  it('tells a lost connection from a refusal', () => {
    expect(isOffline(new TypeError('Failed to fetch'), true)).toBe(true);
    expect(isOffline(new Error('مش مسموح.'), true)).toBe(false);
    expect(isOffline(new Error('مش مسموح.'), false)).toBe(true);
  });

  it('keeps a sale on a session failure, timeout or unclassified database error', async () => {
    for (const err of [
      new AppError('خلصت مدة الدخول. اخرج وادخل تاني.', 'session_expired'),
      toAppError({ message: 'الجهاز ده اتعمله خروج. سجّل دخول تاني.', hint: 'session_ended', code: 'P0001' }),
      new AppError('السيرفر اتأخر في الرد.', null, '57014'),
      toAppError({ message: 'permission denied', code: 'P0001' }),
      new AppError('حصلت مشكلة.'),
    ]) {
      const s = mem();
      queueSale(s, 'u1', 'shop', sale('k-00000009'));
      const r = await flushSales(s, 'u1', 'shop', async () => { throw err; }, isRefusal);
      expect(r).toMatchObject({ sent: 0, left: 1, refused: [] });
      expect(queuedSales(s, 'u1', 'shop').map((x) => x.key)).toEqual(['k-00000009']);
      expect(salesToReview(s, 'u1', 'shop')).toEqual([]);
    }
  });
});
