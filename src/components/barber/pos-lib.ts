import { sourceLabel, type ReceiptSourceKind } from '@/lib/receipt-source';
import { MONEY_MASK, moneyMasked } from './money-mask';
import { uiLocale } from '@/lib/i18n';
/**
 * The POS (كاشير) on the barber desk: shared types and the cart maths.
 * The server (pos_sell) prices every line again; these numbers are only what the barber sees.
 */
/** 'bundle' and 'option' (R13.5) exist only in the cart: the server turns them into service / custom lines. */
export type Kind = 'service' | 'product' | 'drink' | 'custom' | 'bundle' | 'option';
/** R13.5 shop_extras: bundles (several services, one price) and add-ons of a service. */
export type Extras = {
  bundles: { id: string; name: string; services: string[]; price: number; regular: number; active: boolean }[];
  options: { id: string; key: string; name: string; price: number; active: boolean }[];
};
export type Pay = 'cash' | 'card' | 'wallet' | 'other' | 'vodafone_cash' | 'instapay' | 'split' | 'credit';
/** The methods one part of a split payment may use (R14.7). */
export const SPLIT_PAYS = ['cash', 'card', 'wallet', 'other'] as const;

export type Item = {
  id: string; kind: 'product' | 'drink'; name: string; description: string; category: string; photo_url: string | null;
  cost: number | null; price: number; track_stock: boolean; stock: number; low_stock: number; active: boolean; low: boolean;
  variant_group?: string | null; variant?: string | null;
  unit_name?: string; pack_size?: number;
  barcode?: string | null;
};
export type Service = {
  key: string; name: string; duration_min: number; price: number; custom: boolean; chair_id: string | null;
  listed: boolean; active: boolean; offered: boolean; description: string; photo_url: string | null;
  /** R13.5 the owner's category, if any */ category?: string | null;
};
export type Line = {
  kind: Kind; key?: string; item_id?: string; name: string; price: number; qty: number; max?: number | null;
  /** R14.4 the price sold at, when the owner / manager changes it */ own?: number;
  /** R14.5 discount on this line (EGP) */ disc?: number; free_reason?: string;
  /** R14.3 the worker who did it */ worker?: string;
  /** R13.5 the bundle or add-on id */ ref?: string;
};
export type InvoiceLine = { kind?: Kind; key?: string | null; item_id?: string; name: string; price: number; qty?: number; total?: number;
  disc?: number; free_reason?: string; worker?: string; list_price?: number };
export type Invoice = {
  id: string; no: number; barber: string; customer_name: string; customer_phone: string | null; customer_id: string | null;
  source: string; source_kind?: ReceiptSourceKind | null; items: InvoiceLine[]; discount: number; total: number; pay_method: string; note: string; created_at: string;
  ticket_id: string | null; voided_at: string | null; void_reason: string; shop_name?: string; shop_code?: number; shop_area?: string; repeat?: boolean;
  payments?: { method: string; amount: number }[] | null; credit_paid_at?: string | null;
  kind?: 'sale' | 'return'; return_of?: string | null; replaces?: string | null;
  tip?: number; pay_label?: string; promo?: string | null;
};
export type Customer = { id: string; name: string; phone: string | null; visits?: number; spent?: number; last_at?: string | null };
/** A booking opened in the POS. `prices`: each booked service at its share of the booked total (see bookedPrices). */
export type Prefill = { ticketId: string; name: string; phone?: string | null; services: string[]; discount?: number; prices?: Record<string, number>; total?: number } | null;

/**
 * A booking is billed at the price the customer booked at (tickets.price), not today's list: the booked total is
 * split over its services by today's prices, the last one taking the remainder. Same rule as pos_sell on the server,
 * so the cart shows what the invoice will say. With unchanged prices it is exactly today's prices.
 */
export function bookedPrices(keys: string[], current: (k: string) => number, total: number): Record<string, number> {
  const cur = keys.map((k) => current(k));
  const sum = cur.reduce((a, b) => a + b, 0);
  let left = Math.max(0, total);
  const out: Record<string, number> = {};
  keys.forEach((k, i) => {
    const p = i === keys.length - 1 ? left : sum > 0 ? Math.min(left, Math.round((cur[i] * total) / sum)) : 0;
    out[k] = p;
    left -= p;
  });
  return out;
}

export const PAYS: { key: Pay; label: string; icon: string }[] = [
  { key: 'cash', label: 'كاش', icon: 'cash' },
  { key: 'card', label: 'كارت', icon: 'card' },
  { key: 'wallet', label: 'محفظة', icon: 'wallet' },
  { key: 'other', label: 'تاني', icon: 'bank' },
  { key: 'split', label: 'تقسيم', icon: 'sliders' },
  { key: 'credit', label: 'آجل', icon: 'clock' },
];
const PAY_NAMES: Record<string, string> = { cash: 'كاش', card: 'كارت', wallet: 'محفظة', other: 'تاني', vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي', split: 'مقسّم', credit: 'آجل' };
export const payLabel = (k: string) => PAY_NAMES[k] ?? k;

export const lineKey = (l: Pick<Line, 'kind' | 'key' | 'item_id' | 'name' | 'price' | 'ref'>) =>
  l.kind === 'service' ? `s:${l.key}` : l.kind === 'custom' ? `c:${l.name}:${l.price}`
    : l.kind === 'bundle' ? `b:${l.ref}` : l.kind === 'option' ? `o:${l.ref}` : `i:${l.item_id}`;

/** Adds one (or `by`) of a line to the cart, never past the stock left. */
export function addLine(cart: Line[], l: Omit<Line, 'qty'>, by = 1): Line[] {
  const k = lineKey(l);
  const i = cart.findIndex((x) => lineKey(x) === k);
  const cap = (q: number) => Math.max(0, Math.min(99, l.max ?? 99, q));
  if (i < 0) return cap(by) > 0 ? [...cart, { ...l, qty: cap(by) }] : cart;
  const q = cap(cart[i].qty + by);
  return q > 0 ? cart.map((x, j) => (j === i ? { ...x, qty: q } : x)) : cart.filter((_, j) => j !== i);
}

export const qtyOf = (cart: Line[], k: string) => cart.find((x) => lineKey(x) === k)?.qty ?? 0;
export const unitPrice = (l: Line) => l.own ?? l.price;
export const subtotal = (cart: Line[]) => cart.reduce((a, l) => a + unitPrice(l) * l.qty, 0);
/** The line discounts together (R14.5). */
export const lineDiscounts = (cart: Line[]) => cart.reduce((a, l) => a + Math.min(l.disc ?? 0, unitPrice(l) * l.qty), 0);
export const count = (cart: Line[]) => cart.reduce((a, l) => a + l.qty, 0);

/** Discount in pounds from what the barber typed: a number, or a percent («10%»). Never more than the bill. */
export function discountOf(sub: number, typed: string): number {
  const t = typed.trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (!t) return 0;
  const pct = t.endsWith('%');
  const v = Number(pct ? t.slice(0, -1) : t);
  if (!Number.isFinite(v) || v <= 0) return 0;
  const d = pct ? Math.round((sub * Math.min(v, 100)) / 100) : Math.round(v);
  return Math.min(d, sub);
}

/** The key that makes a sale safe to retry (the same key never sells twice). */
export function saleKey(): string {
  const r = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return 'pos-' + r.replace(/[^A-Za-z0-9-]/g, '').slice(0, 40);
}

/** What goes to pos_sell: the server prices services and items itself. */
export const toServer = (cart: Line[]) => cart.map((l) => {
  // a bundle is priced as a whole on the server: no own price or line discount on it
  if (l.kind === 'bundle') return { kind: 'bundle', bundle_id: l.ref, qty: l.qty, ...(l.worker ? { worker: l.worker } : {}) };
  const base = l.kind === 'service' ? { kind: 'service', key: l.key, qty: l.qty }
    : l.kind === 'custom' ? { kind: 'custom', name: l.name, price: l.price, qty: l.qty }
      : l.kind === 'option' ? { kind: 'option', option_id: l.ref, qty: l.qty }
        : { kind: l.kind, item_id: l.item_id, qty: l.qty };
  return {
    ...base,
    ...(l.kind !== 'custom' && l.own != null && l.own !== l.price ? { price: l.own } : {}),
    ...(l.disc ? { disc: Math.min(l.disc, unitPrice(l) * l.qty) } : {}),
    ...(l.free_reason ? { free_reason: l.free_reason } : {}),
    ...(l.worker ? { worker: l.worker } : {}),
  };
});

/** Held invoices (R14.3): carts set aside on this device, to finish later. */
export type Held = { id: string; at: string; cart: Line[]; disc: string; name: string; phone: string };
const heldKey = (shop: string) => `ehlaqly:held:${shop}`;
export function heldList(shop: string): Held[] {
  try { const x = JSON.parse(localStorage.getItem(heldKey(shop)) ?? '[]'); return Array.isArray(x) ? x.slice(0, 20) : []; } catch { return []; }
}
export function heldSave(shop: string, list: Held[]) {
  try { localStorage.setItem(heldKey(shop), JSON.stringify(list.slice(0, 20))); } catch { /* private mode */ }
}

export const n = (x: number) => x.toLocaleString(uiLocale());
/** An amount the seller needs (POS, prices, printed invoices): never hidden. */
export const price = (x: number) => `${n(x)} ج`;
/** A money total: hidden while the desk's «اخفي المبالغ» is on (decision 41). */
export const money = (x: number) => (moneyMasked() ? `${MONEY_MASK} ج` : price(x));
export const fmtTime = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
export const cairoDay = (d = new Date()) => {
  const c = new Date(d.toLocaleString('en-US', { timeZone: 'Africa/Cairo' }));
  return `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, '0')}-${String(c.getDate()).padStart(2, '0')}`;
};

/** Plain text of an invoice, for WhatsApp or the phone's share sheet. */
export function invoiceText(r: Invoice, source = sourceLabel(r.source, r.source_kind)): string {
  const lines = r.items.map((i) => `${i.name}${(i.qty ?? 1) > 1 ? ` × ${i.qty}` : ''}: ${i.total ?? i.price * (i.qty ?? 1)} ج`).join('\n');
  return `فاتورة ${r.shop_name ? r.shop_name + ' ' : ''}#${r.no}\n${fmtTime(r.created_at)}\n${source}\n${lines}${r.discount ? `\nخصم: ${r.discount} ج` : ''}\nالإجمالي: ${r.total} جنيه (${payLabel(r.pay_method)})\nشكرًا لزيارتك · احلقلي`;
}

