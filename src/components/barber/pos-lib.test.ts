import { describe, expect, it } from 'vitest';
import { addLine, bookedPrices, count, discountOf, invoiceText, lineKey, saleKey, subtotal, toServer, type Invoice, type Line } from './pos-lib';

const hair = { kind: 'service' as const, key: 'hair', name: 'قص شعر', price: 80 };
const gel = { kind: 'product' as const, item_id: 'g1', name: 'جل', price: 60, max: 2 };

describe('booked prices (same rule as pos_sell)', () => {
  const now: Record<string, number> = { hair: 120, beard: 60 };
  it('unchanged prices: exactly today\'s list', () => {
    expect(bookedPrices(['hair', 'beard'], (k) => now[k], 180)).toEqual({ hair: 120, beard: 60 });
  });
  it('prices went up after booking: split the booked total, the last takes the remainder', () => {
    expect(bookedPrices(['hair', 'beard'], (k) => now[k], 150)).toEqual({ hair: 100, beard: 50 });
    expect(bookedPrices(['hair', 'beard'], (k) => now[k], 101)).toEqual({ hair: 67, beard: 34 });
  });
  it('one service takes the whole booked price; unknown prices never go negative', () => {
    expect(bookedPrices(['hair'], (k) => now[k], 100)).toEqual({ hair: 100 });
    expect(bookedPrices(['hair', 'beard'], () => 0, 90)).toEqual({ hair: 0, beard: 90 });
  });
});

describe('POS cart', () => {
  it('adds, counts and never goes past the stock left', () => {
    let c: Line[] = [];
    c = addLine(c, hair); c = addLine(c, gel); c = addLine(c, gel); c = addLine(c, gel);
    expect(c.find((l) => lineKey(l) === 'i:g1')?.qty).toBe(2);
    expect(count(c)).toBe(3);
    expect(subtotal(c)).toBe(80 + 120);
    c = addLine(c, gel, -2);
    expect(c.some((l) => l.item_id === 'g1')).toBe(false);
    expect(addLine([], { ...gel, max: 0 })).toEqual([]);   // out of stock
  });

  it('discount: pounds or percent, Arabic digits, never more than the bill', () => {
    expect(discountOf(200, '')).toBe(0);
    expect(discountOf(200, '30')).toBe(30);
    expect(discountOf(200, '10%')).toBe(20);
    expect(discountOf(200, '٥٠')).toBe(50);
    expect(discountOf(200, '500')).toBe(200);
    expect(discountOf(200, '150%')).toBe(200);
    expect(discountOf(200, '-5')).toBe(0);
  });

  it('sends only what the server needs; keys are valid and unique', () => {
    const c = addLine(addLine([], hair), { kind: 'custom', name: 'زيت', price: 15 });
    expect(toServer(c)).toEqual([{ kind: 'service', key: 'hair', qty: 1 }, { kind: 'custom', name: 'زيت', price: 15, qty: 1 }]);
    const a = saleKey(), b = saleKey();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it('customer invoice text shows quantities, discount and payment without the coupon', () => {
    const r = { no: 7, shop_name: 'صالون', created_at: '2026-11-19T10:00:00Z', discount: 10, total: 190, pay_method: 'wallet', source: 'phone', source_kind: 'direct', promo: 'PRIVATE-COUPON',
      items: [{ name: 'قص شعر', price: 80 }, { name: 'جل', price: 60, qty: 2, total: 120 }] } as unknown as Invoice;
    const t = invoiceText(r);
    expect(t).toContain('#7');
    expect(t).toContain('جل × 2: 120 ج');
    expect(t).toContain('خصم: 10 ج');
    expect(t).toContain('محفظة');
    expect(t).toContain('زيارة مباشرة');
    expect(invoiceText({ ...r, source_kind: null })).toContain('اتصل بالتليفون');
    expect(t).not.toContain('PRIVATE-COUPON');
  });
});

describe('hide amounts (Ehlaqly 2.0 decision 41)', () => {
  it('money() and fmt() hide totals while the flag is on; price() never does', async () => {
    const { setMoneyMasked } = await import('./money-mask');
    const { money, price } = await import('./pos-lib');
    const { fmt } = await import('./acc-lib');
    setMoneyMasked(true);
    try {
      expect(money(250)).toBe('•••• ج');
      expect(fmt(250)).toBe('••••');
      expect(price(250)).not.toContain('•');
    } finally { setMoneyMasked(false); }
    expect(money(250)).not.toContain('•');
  });
});
