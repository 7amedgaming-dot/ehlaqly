import { describe, expect, it } from 'vitest';
import { addLine, count, discountOf, invoiceText, lineKey, saleKey, subtotal, toServer, type Invoice, type Line } from './pos-lib';

const hair = { kind: 'service' as const, key: 'hair', name: 'قص شعر', price: 80 };
const gel = { kind: 'product' as const, item_id: 'g1', name: 'جل', price: 60, max: 2 };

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

  it('invoice text shows quantities, the discount and the payment', () => {
    const r = { no: 7, shop_name: 'صالون', created_at: '2026-11-19T10:00:00Z', discount: 10, total: 190, pay_method: 'wallet',
      items: [{ name: 'قص شعر', price: 80 }, { name: 'جل', price: 60, qty: 2, total: 120 }] } as unknown as Invoice;
    const t = invoiceText(r);
    expect(t).toContain('#7');
    expect(t).toContain('جل × 2: 120 ج');
    expect(t).toContain('خصم: 10 ج');
    expect(t).toContain('محفظة');
  });
});
