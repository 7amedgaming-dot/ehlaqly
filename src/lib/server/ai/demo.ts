import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * The made-up shop behind «حمادة» in the admin's barber preview. The tools and the model are the real ones, only the
 * shop's figures come from here: an admin's sign-in could read any real shop, and the preview must never do that.
 */
export const DEMO_SHOP = { id: 'demo', plan: 'pro' };

type Args = Record<string, unknown>;
const DAY = 86_400_000;
const share = (total: number, part: number) => Math.round(total * part);
/** The same day always has the same sales: more on Thursday and Friday, and a little more every month. */
const daySales = (t: number) => { const d = new Date(t), w = d.getUTCDay(); return 900 + (w === 4 || w === 5 ? 700 : 0) + d.getUTCMonth() * 25 + (d.getUTCDate() * 37) % 300; };
function sales(a: Args) {
  const by_day = [];
  for (let t = Date.parse(String(a.p_from)); t <= Date.parse(String(a.p_to)); t += DAY) by_day.push({ day: new Date(t).toISOString().slice(0, 10), total: daySales(t), invoices: Math.round(daySales(t) / 110) });
  return { by_day, total: by_day.reduce((s, x) => s + x.total, 0), invoices: by_day.reduce((s, x) => s + x.invoices, 0) };
}
const STAFF: [name: string, part: number, salary: number][] = [['محمود', 0.45, 3000], ['كريم', 0.33, 2800], ['سيد', 0.22, 2500]];

const DATA: Record<string, (a: Args) => unknown> = {
  shop_dashboard: () => ({ bookings: 8, served: 11, waiting: 2, requests: 1, free_slots: 5, upcoming: [{}, {}, {}], sales: { invoices: 12, total: 1340, average: 112, by_pay: { cash: 940, wallet: 400 } } }),
  shop_sales_report(a) {
    const s = sales(a);
    return { ...s, discount: 0, average: Math.round(s.total / Math.max(1, s.invoices)), by_kind: { service: share(s.total, 0.86), product: share(s.total, 0.14) }, by_pay: { cash: share(s.total, 0.7), wallet: share(s.total, 0.3) },
      top_services: [{ name: 'قص شعر', total: share(s.total, 0.52) }, { name: 'دقن', total: share(s.total, 0.22) }, { name: 'صبغة', total: share(s.total, 0.12) }], top_products: [{ name: 'واكس', total: share(s.total, 0.09) }, { name: 'شامبو', total: share(s.total, 0.05) }] };
  },
  acc_report(a) {
    const s = sales(a), expenses = s.by_day.length * 260, cogs = share(s.total, 0.07), staff = share(s.total, 0.35);
    return { summary: { sales: s.total, cogs, expenses, expenses_pending: 0, staff, net: s.total - cogs - expenses - staff },
      expenses_by_category: [{ name: 'إيجار', amount: share(expenses, 0.6) }, { name: 'كهربا ومية ونت', amount: share(expenses, 0.25) }, { name: 'أدوات', amount: share(expenses, 0.15) }],
      by_barber: STAFF.map(([barber, part]) => ({ barber, invoices: share(s.invoices, part), total: share(s.total, part) })) };
  },
  acc_staff_list(a) {
    const from = `${String(a.p_month)}-01`, end = new Date(from); end.setUTCMonth(end.getUTCMonth() + 1);
    const { total } = sales({ p_from: from, p_to: new Date(Math.min(end.getTime() - DAY, Date.now())).toISOString().slice(0, 10) });
    return STAFF.map(([barber, part, salary]) => { const mine = share(total, part), commission = share(mine, 0.1); return { barber, sales: mine, commission, salary, bonus: 0, advances: 500, deductions: 0, paid: 0, due: salary + commission - 500 }; });
  },
  shop_item_list: () => [['واكس', 90, 2, 5], ['شامبو', 60, 12, 3], ['أمواس', 5, 40, 50], ['كريم شعر', 75, 9, 3]].map(([name, price, stock, low_stock]) => ({ name, price, stock, low_stock, low: stock <= low_stock, active: true })),
  shop_debts: () => ({ total: 650, limit: 500, customers: [{}, {}, {}] }),
  acc_overview: () => ({ owner: true, categories: [['rent', 'إيجار'], ['power', 'كهربا ومية ونت'], ['tools', 'أدوات'], ['other', 'حاجات تانية']].map(([key, name]) => ({ key, name, active: true })) }),
};

/** The help and the plans are public and real; any other function is refused, never passed on. */
export function demoDb(real: SupabaseClient): SupabaseClient {
  const rpc = async (fn: string, args: Args = {}) => {
    if (fn === 'faq_list') return real.rpc(fn, args);
    if (fn === 'plans_public') return real.rpc(fn, {});
    return Object.hasOwn(DATA, fn) ? { data: DATA[fn](args), error: null } : { data: null, error: { code: 'P0001', message: 'البيانات دي مش متاحة في المعاينة.' } };
  };
  return { rpc } as unknown as SupabaseClient;
}
