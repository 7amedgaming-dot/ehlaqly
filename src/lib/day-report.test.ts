import { describe, expect, it } from 'vitest';
import { dayReportText, type DayReport } from './day-report';

const base: DayReport = {
  day: '2026-12-01', shop: 'صالون', invoices: 3, sales: 450, discounts: 0, voided: 1, by_pay: { cash: 300, instapay: 150 },
  by_barber: [{ barber: 'سيد', n: 3, amount: 450 }], expenses: null,
  shifts: [{ id: 's', opened_at: '', closed_at: 'x', opening_cash: 100, expected_cash: 400, counted_cash: 390, diff: -10, reopen_count: 1, reopen_reason: 'غلط في العد', closed_by_name: null }],
  bookings: { done: 2, no_show: 1, cancelled: 0 }, open_items: { live: 0, unbilled: 1, open_shift: false },
};

describe('end-of-day report text', () => {
  it('has the sales, payments, shifts and what is still open; no expenses without them', () => {
    const t = dayReportText(base);
    expect(t).toContain('المبيعات: ٤٥٠ جنيه (٣ فاتورة)');
    expect(t).toContain('• إنستاباي: ١٥٠');
    expect(t).toContain('اتفتحت تاني (غلط في العد)');
    expect(t).toContain('لسه مفتوح: ١ حجز خلص من غير فاتورة');
    expect(t).not.toContain('المصاريف');
  });
  it('shows expenses and the net when the role may see them', () => {
    expect(dayReportText({ ...base, expenses: 50 })).toContain('الصافي: ٤٠٠');
  });
});
