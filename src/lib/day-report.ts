import { uiLocale } from '@/lib/i18n';
/** The end-of-day report (acc_day_report, R12.4) as plain text to share on WhatsApp or anywhere. */
export type DayReport = {
  day: string; shop: string; invoices: number; sales: number; discounts: number; voided: number;
  by_pay: Record<string, number>; by_barber: { barber: string; n: number; amount: number }[]; expenses: number | null;
  shifts: { id: string; opened_at: string; closed_at: string | null; opening_cash: number; expected_cash: number | null;
    counted_cash: number | null; diff: number | null; reopen_count: number; reopen_reason: string; closed_by_name: string | null }[];
  bookings: { done: number; no_show: number; cancelled: number };
  open_items: { live: number; unbilled: number; open_shift: boolean };
};

const PAY: Record<string, string> = { cash: 'كاش', vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي', card: 'كارت', wallet: 'محفظة', other: 'تاني' };
const n = (v: number | string | null | undefined) => Number(v ?? 0).toLocaleString(uiLocale());

export function dayReportText(r: DayReport): string {
  const lines = [`تقرير يوم ${r.day} · ${r.shop}`, '',
    `المبيعات: ${n(r.sales)} جنيه (${n(r.invoices)} فاتورة)`];
  if (Number(r.discounts)) lines.push(`خصومات: ${n(r.discounts)}`);
  if (r.voided) lines.push(`فواتير ملغية: ${n(r.voided)}`);
  for (const [k, v] of Object.entries(r.by_pay)) lines.push(`• ${PAY[k] ?? k}: ${n(v)}`);
  if (r.expenses != null) lines.push(`المصاريف: ${n(r.expenses)}`, `الصافي: ${n(Number(r.sales) - Number(r.expenses))}`);
  if (r.by_barber.length) { lines.push('', 'الحلاقين:'); for (const b of r.by_barber) lines.push(`• ${b.barber}: ${n(b.n)} · ${n(b.amount)} جنيه`); }
  lines.push('', `الحجوزات: ${n(r.bookings.done)} خلصت · ${n(r.bookings.no_show)} مجوش · ${n(r.bookings.cancelled)} اتلغت`);
  for (const s of r.shifts) {
    lines.push(s.closed_at
      ? `وردية: المفروض ${n(s.expected_cash)} · اتعد ${n(s.counted_cash)} · الفرق ${n(s.diff)}${s.reopen_count ? ` · اتفتحت تاني (${s.reopen_reason})` : ''}`
      : `وردية مفتوحة من أول اليوم بـ ${n(s.opening_cash)}`);
  }
  const open = [r.open_items.live && `${n(r.open_items.live)} حجز لسه شغال`, r.open_items.unbilled && `${n(r.open_items.unbilled)} حجز خلص من غير فاتورة`,
    r.open_items.open_shift && 'الوردية لسه مفتوحة'].filter(Boolean);
  if (open.length) lines.push('', `لسه مفتوح: ${open.join(' · ')}`);
  return lines.join('\n');
}
