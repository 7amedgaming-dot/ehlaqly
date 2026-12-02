/** Shared bits for the accounting screens (الحسابات). */
import { uiLocale } from '@/lib/format';

export type Account = { id: string; name: string; kind: string; pay_method: string | null; active: boolean; balance: number | null };
export type Category = { key: string; name: string; active: boolean };
export type AccSettings = { tax_pct: number; service_pct: number; decimals: number; receipt_header: string; hide_cards: string[]; tier?: number };
export type Shift = { id: string; opened_at: string; opening_cash: number; closed_at: string | null; expected_cash: number | null; counted_cash: number | null; diff: number | null; note: string };
export type Overview = {
  owner: boolean; tier: number; settings: AccSettings; accounts: Account[]; categories: Category[];
  today: { sales: number; invoices: number; expenses: number | null }; shift: Shift | null;
  recurring: { id: string; category: string; amount: number; day: number; account_id: string | null; note: string; active: boolean }[] | null;
  supplier_due: number | null; low_stock: number;
};

export const KIND_NAME: Record<string, string> = { cash: 'كاش', wallet: 'محفظة', instapay: 'إنستاباي', bank: 'بنك', custom: 'تاني' };
export const LEDGER_KIND: Record<string, string> = {
  sale: 'بيع', expense: 'مصروف', transfer: 'تحويل', supplier_payment: 'دفعة لمورد', staff_payout: 'قبض / سلفة', opening: 'رصيد أول المدة', adjust: 'فرق وردية',
};

/** Money with the shop's number of decimals. */
export const fmt = (x: number | string | null | undefined, decimals = 0) =>
  Number(x ?? 0).toLocaleString(uiLocale(), { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** Latin digits from what was typed (Arabic digits allowed), as a number or NaN. */
export const num = (v: string) => Number(v.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[^\d.]/g, ''));

export const monthNow = () => {
  const c = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Cairo' }));
  return `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, '0')}`;
};

/** CSV text (UTF-8 with BOM so Excel shows Arabic), quoted where needed. */
export function toCsv(rows: Record<string, unknown>[], cols: { key: string; label: string }[]): string {
  const q = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [cols.map((c) => q(c.label)).join(','), ...rows.map((r) => cols.map((c) => q(r[c.key])).join(','))].join('\r\n');
}

/** Saves the CSV on the phone / computer. */
export function downloadCsv(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Service charge then tax on what is left after the discount, rounded to whole pounds (what the POS adds). */
export function charges(afterDiscount: number, servicePct: number, taxPct: number) {
  const service = servicePct > 0 ? Math.round((afterDiscount * servicePct) / 100) : 0;
  const tax = taxPct > 0 ? Math.round(((afterDiscount + service) * taxPct) / 100) : 0;
  return { service, tax };
}
