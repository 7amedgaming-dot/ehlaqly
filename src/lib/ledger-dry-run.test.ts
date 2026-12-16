import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

type Line = { account: string; amount: number };
type Plan = {
  entries: { source: string; kind: string; lines: Line[] }[];
  findings: Record<string, number>;
  unbalanced: number;
  balances: Record<string, number>;
};
const { plan } = createRequire(import.meta.url)('../../scripts/ledger-dry-run.cjs') as {
  plan: (rows: { invoices: object[]; refunds: object[]; expenses: object[] }) => Plan;
};

const inv = (id: string, egp: number, extra: object = {}) =>
  ({ id, status: 'paid', provider: 'instapay', kind: 'plan', egp, settled_at: '2026-12-01', day: '2026-12-01', ...extra });

describe('ledger dry run (A4-04)', () => {
  it('posts balanced entries only for money really collected, refunded or spent', () => {
    const p = plan({
      invoices: [
        inv('a', 250), inv('b', 0, { provider: 'coupon' }), inv('c', 99.99, { kind: 'branches', provider: 'vodafone_cash' }),
        inv('d', 300, { status: 'pending' }), inv('e', 100, { settled_at: null }),
      ],
      refunds: [
        { id: 'r1', invoice_id: 'a', egp: 50, method: 'instapay', day: '2026-12-02' },
        { id: 'r2', invoice_id: 'd', egp: 10, method: 'cash', day: '2026-12-02' },
      ],
      expenses: [
        { id: 'x1', category: 'hosting', amount: 0.1, voided_at: null, day: '2026-12-03' },
        { id: 'x2', category: 'ads', amount: 500, voided_at: '2026-12-04', day: '2026-12-03' },
      ],
    });
    expect(p.unbalanced).toBe(0);
    expect(p.entries.map((e) => e.source)).toEqual(['invoice:a', 'invoice:c', 'invoice:e', 'refund:r1', 'expense:x1']);
    expect(p.findings).toMatchObject({ free_or_coupon_paid: 1, paid_without_settled_at: 1, refund_of_unpaid: 1, voided_expenses_skipped: 1, expense_without_treasury: 1 });
    // piasters, never float pounds: 99.99 + 0.1 stay exact
    expect(p.balances).toEqual({
      'treasury:instapay': 25000 + 10000 - 5000, 'revenue:subscriptions': -35000,
      'treasury:vodafone_cash': 9999, 'revenue:branches': -9999,
      'contra_revenue:refunds': 5000, 'expense:hosting': 10, 'treasury:unassigned': -10,
    });
  });

  it('keeps add-on money out of subscriptions and manual income', () => {
    const p = plan({ invoices: [inv('extra', 100, { kind: 'quota_addon' })], refunds: [], expenses: [] });
    expect(p.balances).toEqual({ 'treasury:instapay': 10000, 'revenue:quota_addon': -10000 });
    expect(p.unbalanced).toBe(0);
  });

  it('flags a refund larger than its invoice and a repeated source', () => {
    const p = plan({
      invoices: [inv('a', 100), inv('a', 100)],
      refunds: [{ id: 'r1', invoice_id: 'a', egp: 80, method: 'bank', day: 'x' }, { id: 'r2', invoice_id: 'a', egp: 30, method: 'bank', day: 'x' }],
      expenses: [],
    });
    expect(p.findings.refund_over_invoice).toBe(1);
    expect(p.findings.duplicate_source).toBe(1);
    expect(p.entries.filter((e) => e.kind === 'revenue')).toHaveLength(1);
  });
});
