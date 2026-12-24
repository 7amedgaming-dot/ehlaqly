import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AiAction, AiCard, AiLink, AiRole } from '@/lib/ai';
import type { ToolSpec } from './engines';

/**
 * What the assistant can do. Every tool calls an existing database function with the person's OWN sign-in, so the
 * database decides what they may see, exactly as on the screens. No tool writes: a change comes back as an `action`
 * the person confirms. Customers' names and phones never go to the model, and workers' names go as STAFF_1, STAFF_2.
 */
export type Ctx = {
  db: SupabaseClient; role: AiRole; today: string;
  perms: string[];                                  // admin: the platform permissions
  shop: { id: string; plan: string | null } | null; // barber: the open shop, already checked against my_shops
  place: { lat: number; lng: number } | null;       // customer: the location they chose, if any
  names: Map<string, string>;                       // STAFF_1 → the real name, put back in the final answer
};
type Out = { data: unknown; card?: AiCard; links?: AiLink[]; action?: AiAction };
type J = Record<string, unknown>;
type Tool = { roles: AiRole[]; perm?: string; about: string; params?: Record<string, string>; need?: string[]; run: (c: Ctx, a: J) => Promise<Out> };

export class ToolError extends Error {}

async function rpc<T = J>(c: Ctx, fn: string, args: J = {}): Promise<T> {
  const { data, error } = await c.db.rpc(fn, args);
  if (error) {
    // P0001 is our own Arabic message for the person; anything else is internal
    if (error.code === 'P0001') throw new ToolError(error.message);
    console.error('ai tool failed', fn, error.code);
    throw new ToolError('البيانات دي مش متاحة دلوقتي.');
  }
  return data as T;
}

const obj = (x: unknown): J => (x && typeof x === 'object' && !Array.isArray(x) ? (x as J) : {});
const list = (x: unknown): J[] => (Array.isArray(x) ? (x as J[]) : []);
const pick = (x: unknown, keys: string[]): J => Object.fromEntries(keys.filter((k) => obj(x)[k] != null).map((k) => [k, obj(x)[k]]));
/** admin_stats under names that say what each number is: the model read «expected» as a commission and «rejected» as refusals only. */
const STATS: Record<string, string> = {
  shops_new: 'new_shops', customers_new: 'new_customers', bookings: 'app_bookings', accepted: 'app_bookings_accepted',
  rejected: 'app_bookings_refused_or_expired_without_reply', finished: 'haircuts_finished_app_and_walk_in', no_shows: 'no_shows_app_and_walk_in',
  platform_collected_egp: 'subscriptions_paid_to_ehlaqly_egp', platform_expected_egp: 'subscription_invoices_not_paid_yet_egp',
  shop_sales_egp: 'shops_own_sales_egp_not_ehlaqly_income', shops_live: 'shops_live_now', shops_paying: 'shops_on_paid_plan_now',
  shops_trial: 'shops_in_free_period_now', shops_pending: 'shops_waiting_approval_now', payments_waiting: 'payments_waiting_confirmation_now',
};
const stats = (x: unknown): J => Object.fromEntries(Object.entries(STATS).filter(([k]) => obj(x)[k] != null).map(([k, name]) => [name, obj(x)[k]]));
const text = (x: unknown, max = 80) => String(x ?? '').trim().slice(0, max);
const n = (x: unknown) => Number(x ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const egp = (x: unknown) => `${n(x)} ج`;

const isDay = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x));
/** The asked period, never past today; this month so far when it is missing or wrong. */
export function period(c: Pick<Ctx, 'today'>, a: J): { p_from: string; p_to: string } {
  const to = isDay(a.to) && a.to < c.today ? a.to : c.today;
  const month = to.slice(0, 8) + '01';
  const from = isDay(a.from) && a.from <= to ? a.from : month;
  const oldest = new Date(Date.parse(to) - 365 * 86_400_000).toISOString().slice(0, 10);
  return { p_from: from < oldest ? oldest : from, p_to: to };
}
const span = (p: { p_from: string; p_to: string }) => (p.p_from === p.p_to ? p.p_to : `${p.p_from} → ${p.p_to}`);

function alias(c: Ctx, name: unknown): string {
  const real = text(name) || 'من غير اسم';
  for (const [k, v] of c.names) if (v === real) return k;
  const k = `STAFF_${c.names.size + 1}`;
  c.names.set(k, real);
  return k;
}
export const realNames = (c: Pick<Ctx, 'names'>, s: string) => s.replace(/STAFF[_ -]?(\d+)/gi, (m, i) => c.names.get(`STAFF_${i}`) ?? m);

const shopOf = (c: Ctx) => { if (!c.shop) throw new ToolError('افتح محلك الأول.'); return c.shop; };
const PERIOD = { from: 'أول يوم YYYY-MM-DD', to: 'آخر يوم YYYY-MM-DD' };

const TOOLS: Record<string, Tool> = {
  /* ---------------------------------------------------------------- admin */
  get_dashboard_summary: {
    roles: ['admin'], perm: 'stats', params: PERIOD,
    about: 'أرقام المنصة في فترة: محلات وزباين جداد، حجوزات، اشتراكات محصّلة، ومقارنة بالفترة اللي قبلها بنفس الطول (previous). مفيهوش المحلات جت منين (get_signup_sources) ولا تفصيل المرفوض واللي وقته خلص (get_bookings_report).',
    async run(c, a) {
      const p = period(c, a);
      const d = await rpc(c, 'admin_stats', p);
      return {
        data: { ...stats(d), previous: stats(d.previous) },
        card: { title: 'أداء المنصة', period: span(p), rows: [['محلات جديدة', n(d.shops_new)], ['زباين جداد', n(d.customers_new)], ['حجوزات', n(d.bookings)], ['اشتراكات محصّلة', egp(d.platform_collected_egp)]] },
        links: [{ label: 'لوحة المعلومات', href: '/admin#home' }],
      };
    },
  },
  get_financial_report: {
    roles: ['admin'], perm: 'books', params: PERIOD,
    about: 'حسابات شركة احلقلي: الإيرادات والمصروفات والربح، والإيراد الشهري المتكرر MRR، والإيراد حسب الباقة والشهر.',
    async run(c, a) {
      const p = period(c, a), d = await rpc(c, 'admin_books', p);
      return {
        data: { ...pick(d, ['revenue_egp', 'net_revenue_egp', 'refunds_egp', 'discounts_egp', 'expenses', 'profit_egp', 'mrr_egp', 'arr_egp', 'by_month', 'by_plan', 'by_method']), paid_subscription_invoices: d.invoices, expenses_by_category: list(d.expenses_by_category).slice(0, 12),
          note: 'الإيرادات = فواتير اشتراك المحلات اللي اتدفعت في الفترة. لو صفر يبقى مفيش محل دفع اشتراك في الفترة دي.' },
        card: { title: 'حسابات احلقلي', period: span(p), rows: [['الإيرادات', egp(d.revenue_egp)], ['المصروفات', egp(d.expenses)], ['صافي الربح', egp(d.profit_egp)]] },
        links: [{ label: 'السيستم', href: '/admin#books' }],
      };
    },
  },
  get_subscription_report: {
    roles: ['admin'], perm: 'stats',
    about: 'دلوقتي: عدد المحلات في كل باقة (تجربة، مدفوع، سماح، منتهي)، والمهام المستنية (محلات، مدفوعات، دعم)، وصحة الإشعارات.',
    async run(c) {
      const d = await rpc(c, 'admin_ops_summary'), tasks = obj(d.tasks);
      return {
        data: { ...pick(d, ['tasks', 'health']), by_plan: list(d.by_plan).map((x) => pick(x, ['name', 'trial', 'active', 'grace', 'ended', 'total'])) },
        card: { title: 'المستني دلوقتي', rows: [['محلات مستنية موافقة', n(tasks.shops_pending)], ['مدفوعات مستنية', n(tasks.payments_waiting)], ['طلبات دعم مفتوحة', n(tasks.support_open)]] },
      };
    },
  },
  get_active_users: {
    roles: ['admin'], perm: 'stats', params: PERIOD,
    about: 'النشاط: زباين وحلاقين استخدموا التطبيق في يوم وأسبوع وشهر، المحلات المفتوحة، الرجوع بعد التسجيل، ورحلة الزبون والمحل. مفيش عدد «متصل في اللحظة دي».',
    async run(c, a) {
      const p = period(c, a), d = await rpc(c, 'admin_activity', p), cu = obj(d.customers), b = obj(d.barbers);
      return {
        data: pick(d, ['since', 'customers', 'barbers', 'quiet_customers', 'shops', 'retention', 'journey', 'shop_journey', 'rebook']),
        card: { title: 'النشاط', period: p.p_to, rows: [['زباين نشطين في الشهر', cu.month == null ? '—' : n(cu.month)], ['حلاقين نشطين في الشهر', b.month == null ? '—' : n(b.month)], ['محلات مفتوحة', n(obj(d.shops).open)]] },
      };
    },
  },
  get_download_report: {
    roles: ['admin'], perm: 'stats', params: PERIOD,
    about: 'ضغطات زرار جوجل بلاي وتحميل APK وتثبيت PWA من موقعنا (مش أرقام Google Play نفسها).',
    async run(c, a) {
      const p = period(c, a);
      const i = await rpc(c, 'admin_install_counts', p);
      const sum = (k: string) => list(i.rows).filter((x) => x.kind === k).reduce((t, x) => t + Number(x.n ?? 0), 0);
      return {
        data: { counted_since: i.since, installs: i.rows },
        card: { title: 'التحميلات من موقعنا', period: span(p), rows: [['فتح صفحة جوجل بلاي', n(sum('play_open'))], ['تحميل APK', n(sum('apk_download'))], ['تثبيت PWA', n(sum('pwa_installed'))]] },
      };
    },
  },
  get_signup_sources: {
    roles: ['admin'], perm: 'stats', params: PERIOD,
    about: 'المحلات الجديدة جت منين: عدد المحلات من كل مصدر أو حملة إعلانية. باقة المحل أو الفترة المجانية مش مصدر.',
    async run(c, a) {
      const p = period(c, a), rows = list(await rpc<unknown>(c, 'admin_signup_sources', p));
      const sum = (known: boolean) => rows.filter((x) => !!(x.source || x.campaign) === known).reduce((t, x) => t + Number(x.shops ?? 0), 0);
      return {
        data: { shops_with_known_source: sum(true), shops_with_no_recorded_source: sum(false), sources: rows.filter((x) => x.source || x.campaign).slice(0, 15) },
        card: { title: 'المحلات جت منين', period: span(p), rows: [['مصدرها متسجل', n(sum(true))], ['مصدرها مش متسجل', n(sum(false))]] },
      };
    },
  },
  get_beon_usage: {
    roles: ['admin'], perm: 'stats', params: PERIOD,
    about: 'أكواد التأكيد (BeOn): اتطلب كام واتأكد كام وفشل كام. رصيد BeOn نفسه مش متوصل.',
    async run(c, a) {
      const p = period(c, a), d = await rpc(c, 'admin_otp_usage', p);
      const sum = (k: string) => list(d.rows).reduce((t, x) => t + Number(x[k] ?? 0), 0);
      return { data: { counted_since: d.since, by_purpose: d.rows }, card: { title: 'أكواد التأكيد', period: span(p), rows: [['اتطلب', n(sum('requested'))], ['اتأكد', n(sum('confirmed'))], ['فشل', n(sum('failed'))]] } };
    },
  },
  get_bookings_report: {
    roles: ['admin'], perm: 'bookings.read', params: PERIOD,
    about: 'الحجوزات على المنصة: العدد حسب الحالة (اتلغى، اترفض، ما اتردش عليه، مجاش) والمصدر، متوسط الانتظار.',
    async run(c, a) {
      const p = period(c, a), d = await rpc(c, 'admin_booking_report', p), by = obj(d.by_status);
      return {
        data: {
          ...pick(d, ['total', 'by_status', 'by_source', 'avg_wait_min', 'late_now']),
          cancelled_rejected_or_expired_pct_of_all: d.cancel_pct, no_show_pct_of_all: d.no_show_pct,
          // the reason a barber typed can name a customer, so it stays on the booking's page
          note: 'rejected = الحلاق رفض، expired = وقت الطلب خلص من غير رد من الحلاق، cancelled = اتلغى. أسباب الرفض والإلغاء مش في التقرير ده: قول إنها مكتوبة في تفاصيل كل حجز في صفحة الحجوزات، ومتخمنهاش.',
        },
        card: { title: 'الحجوزات', period: span(p), rows: [['الكل', n(d.total)], ['اتلغى', n(by.cancelled)], ['اترفض', n(by.rejected)], ['ما اتردش عليه', n(by.expired)], ['مجاش', n(by.no_show)]] },
        links: [{ label: 'الحجوزات', href: '/admin#bookings' }],
      };
    },
  },
  get_support_report: {
    roles: ['admin'], perm: 'support.tickets', params: PERIOD,
    about: 'خدمة العملاء: طلبات الدعم، المحلول منها، متوسط أول رد ووقت الحل.',
    async run(c, a) {
      const p = period(c, a), d = await rpc(c, 'admin_support_report', p);
      return { data: d, card: { title: 'الدعم', period: span(p), rows: [['اتفتح', n(d.opened)], ['اتحل', n(d.resolved)], ['مستني أول رد', n(d.waiting_first_reply)]] }, links: [{ label: 'المساعدة', href: '/admin#help' }] };
    },
  },

  /* ---------------------------------------------------------------- barber */
  get_shop_today: {
    roles: ['barber'], about: 'محلي النهارده: المبيعات، عدد اللي اتخدموا، المستنيين في الدور، الطلبات الجديدة والحجوزات.',
    async run(c) {
      const d = await rpc(c, 'shop_dashboard', { p_shop: shopOf(c).id }), s = obj(d.sales);
      return {
        data: { ...pick(d, ['day', 'bookings', 'served', 'waiting', 'requests', 'free_slots']), next_turns: list(d.upcoming).length, sales: pick(s, ['invoices', 'total', 'average', 'by_pay']) },
        card: { title: 'النهارده', period: c.today, rows: [['المبيعات', egp(s.total)], ['اتخدموا', n(d.served)], ['في الدور', n(d.waiting)], ['طلبات جديدة', n(d.requests)]] },
      };
    },
  },
  get_shop_sales: {
    roles: ['barber'], params: PERIOD, about: 'مبيعات المحل في فترة: الإجمالي، عدد الفواتير، المتوسط، حسب اليوم وطريقة الدفع، وأكتر الخدمات والمنتجات مبيعًا.',
    async run(c, a) {
      const p = period(c, a), d = await rpc(c, 'shop_sales_report', { p_shop: shopOf(c).id, ...p });
      return {
        data: { ...pick(d, ['invoices', 'total', 'discount', 'average', 'by_kind', 'by_pay', 'top_services', 'top_products']), by_day: list(d.by_day).slice(-31) },
        card: { title: 'المبيعات', period: span(p), rows: [['الإجمالي', egp(d.total)], ['الفواتير', n(d.invoices)], ['متوسط الفاتورة', egp(d.average)]] },
      };
    },
  },
  get_shop_profit: {
    roles: ['barber'], params: PERIOD, about: 'لصاحب المحل: المصروفات حسب النوع، صافي الربح، ومبيعات كل عامل (مين باع أكتر).',
    async run(c, a) {
      const p = period(c, a), d = await rpc(c, 'acc_report', { p_shop: shopOf(c).id, ...p }), s = obj(d.summary);
      const staff = list(d.by_barber).slice(0, 15);
      return {
        data: { summary: s, expenses_by_category: list(d.expenses_by_category).map((x) => pick(x, ['name', 'amount'])), staff_sales: staff.map((x) => ({ name: alias(c, x.barber), invoices: x.invoices, total: x.total })) },
        card: { title: 'الحسابات', period: span(p), rows: [['المبيعات', egp(s.sales)], ['المصروفات', egp(Number(s.expenses ?? 0) + Number(s.expenses_pending ?? 0))], ['مدفوع للعمال', egp(s.staff)], ['صافي الربح', egp(s.net)]] },
      };
    },
  },
  get_staff_pay: {
    roles: ['barber'], params: { month: 'الشهر YYYY-MM' }, about: 'لصاحب المحل: مرتب وعمولة وسلف كل عامل في شهر، والباقي له.',
    async run(c, a) {
      const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(a.month)) ? String(a.month) : c.today.slice(0, 7);
      const rows = list(await rpc<unknown>(c, 'acc_staff_list', { p_shop: shopOf(c).id, p_month: month })).slice(0, 15);
      return {
        data: rows.map((x) => ({ name: alias(c, x.barber), ...pick(x, ['sales', 'commission', 'salary', 'bonus', 'advances', 'deductions', 'paid', 'due', 'days_worked']) })),
        card: { title: 'الباقي للعمال', period: month, rows: rows.map((x) => [text(x.barber) || 'من غير اسم', egp(x.due)]) },
      };
    },
  },
  get_inventory_status: {
    roles: ['barber'], about: 'المخزون: المنتجات اللي قربت تخلص، وعدد المنتجات وأسعارها.',
    async run(c) {
      const items = list(await rpc<unknown>(c, 'shop_item_list', { p_shop: shopOf(c).id })).filter((x) => x.active);
      const low = items.filter((x) => x.low).slice(0, 20);
      return {
        data: { products: items.length, running_low: low.map((x) => pick(x, ['name', 'stock', 'low_stock'])), some_products: items.slice(0, 25).map((x) => pick(x, ['name', 'price', 'stock'])) },
        card: { title: low.length ? 'قربت تخلص' : 'المخزون', rows: low.length ? low.map((x) => [text(x.name), n(x.stock)]) : [['منتجات قربت تخلص', '0']] },
      };
    },
  },
  get_shop_debts: {
    roles: ['barber'], about: 'المديونيات: إجمالي الفلوس اللي على الزباين وعددهم.',
    async run(c) {
      const d = await rpc(c, 'shop_debts', { p_shop: shopOf(c).id }), who = list(d.customers).length;
      return { data: { total: d.total, customers: who, limit: d.limit }, card: { title: 'المديونيات', rows: [['الإجمالي', egp(d.total)], ['عدد الزباين', n(who)]] } };
    },
  },
  add_expense: {
    roles: ['barber'], params: { category: 'نوع المصروف بالعربي، زي كهرباء', amount: 'number: المبلغ بالجنيه', note: 'ملاحظة قصيرة' }, need: ['category', 'amount'],
    about: 'يجهّز مصروف على المحل ويعرضه للتأكيد. مش بيسجله: صاحب المحل لازم يدوس «سجّل».',
    async run(c, a) {
      const shop = shopOf(c).id, amount = Number(a.amount);
      if (!Number.isInteger(amount) || amount < 1 || amount > 10_000_000) throw new ToolError('المبلغ لازم يكون رقم صحيح بالجنيه.');
      const o = await rpc(c, 'acc_overview', { p_shop: shop });
      if (!o.owner) throw new ToolError('صاحب المحل بس اللي يسجل مصروفات.');
      const cats = list(o.categories).filter((x) => x.active), asked = text(a.category);
      const cat = cats.find((x) => x.name === asked || x.key === asked) ?? cats.find((x) => words(text(x.name)).some((w) => words(asked).some((v) => v.startsWith(w) || w.startsWith(v))));   // «كهرباء» is «كهربا ومية ونت»
      if (!cat) throw new ToolError(`مفيش نوع بالاسم ده. الأنواع: ${cats.map((x) => x.name).join('، ')}`);
      return { data: { waiting_for_confirmation: true, category: cat.name, amount }, action: { kind: 'expense', shop, category: String(cat.key), categoryName: String(cat.name), amount, note: text(a.note, 120) } };
    },
  },

  /* ---------------------------------------------------------------- customer */
  search_nearby_shops: {
    roles: ['customer'], params: { q: 'اسم محل أو منطقة، فاضي = الكل', radius_km: 'number: 1 أو 3 أو 5 أو 10 أو 20' },
    about: 'محلات الحلاقة الحقيقية على احلقلي: التقييم، أقل سعر، مفتوح ولا لأ، الدور، والمسافة لو المستخدم محدد مكانه.',
    async run(c, a) {
      const q = text(a.q, 60);
      const d = await rpc(c, 'shops_search', { p_lat: c.place?.lat ?? null, p_lng: c.place?.lng ?? null, p_radius_km: Number(a.radius_km) || 5, p_q: q || null, p_limit: 6 });
      const shops = list(d.shops);
      return {
        data: { user_location_known: !!c.place, total: d.total, shops: shops.map((x) => ({ ...pick(x, ['slug', 'name', 'area', 'rating_avg', 'rating_count', 'is_open', 'queue_len', 'free_chairs', 'min_price', 'distance_km', 'offer']), services: Array.isArray(x.service_names) ? x.service_names.slice(0, 8) : [] })) },
        links: shops.map((x) => ({ label: text(x.name), href: `/s/${encodeURIComponent(String(x.slug))}` })),
      };
    },
  },
  get_shop_details: {
    roles: ['customer'], params: { slug: 'slug المحل من نتيجة البحث' }, need: ['slug'], about: 'خدمات محل معين وأسعارها ومواعيده والدور عنده.',
    async run(c, a) {
      const d = await rpc<J | null>(c, 'shop_public', { p_slug: text(a.slug) });
      if (!d) throw new ToolError('المحل ده مش موجود.');
      return {
        data: { ...pick(d, ['name', 'area', 'hours', 'offer', 'rating_avg', 'rating_count', 'is_open', 'opens_at', 'bookable', 'queue_len', 'free_chairs']), services: list(d.services).slice(0, 25).map((x) => pick(x, ['name', 'price', 'duration_min'])) },
        links: [{ label: text(d.name), href: `/s/${encodeURIComponent(String(d.slug))}` }],
      };
    },
  },
  get_available_slots: {
    roles: ['customer'], params: { slug: 'slug المحل من نتيجة البحث', day: 'اليوم YYYY-MM-DD' }, need: ['slug', 'day'], about: 'المواعيد الفاضية في محل في يوم.',
    async run(c, a) {
      const day = isDay(a.day) && a.day >= c.today ? a.day : c.today;
      const s = await rpc<J | null>(c, 'shop_public', { p_slug: text(a.slug) });
      if (!s) throw new ToolError('المحل ده مش موجود.');
      const free = list(await rpc<unknown>(c, 'shop_slots', { p_shop: s.id, p_day: day })).filter((x) => Number(x.free) > 0);
      return {
        data: { shop: s.name, day, free_times: free.slice(0, 40).map((x) => new Date(String(x.at)).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' })) },
        links: [{ label: text(s.name), href: `/s/${encodeURIComponent(String(s.slug))}` }],
      };
    },
  },
  get_my_bookings: {
    roles: ['customer'], about: 'حجوزات المستخدم نفسه: الحالة ورقم الدور والميعاد، والمحلات اللي راحها قبل كده.',
    async run(c) {
      const all = list(await rpc<unknown>(c, 'my_bookings')).slice(0, 8);
      return {
        data: all.map((x) => ({ ...pick(x, ['shop', 'slug', 'status', 'tab', 'numbers', 'people', 'price']), when_cairo: x.scheduled_at ? new Date(String(x.scheduled_at)).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }) : 'في الدور من غير ميعاد' })),
        links: all.filter((x) => x.tab === 'upcoming' || x.tab === 'in_progress').map((x) => ({ label: `حجزك في ${text(x.shop)}`, href: `/r/${String(x.request_id)}` })),
      };
    },
  },

  /* ---------------------------------------------------------------- everyone but the admin */
  search_help: {
    roles: ['barber', 'customer'], params: { q: 'كلمات السؤال' }, need: ['q'],
    about: 'دليل احلقلي: طريقة الاستخدام، التسجيل، الحجز، الدور، الاشتراك، حل المشاكل. استخدمها قبل ما تشرح أي حاجة عن التطبيق.',
    async run(c, a) { return { data: await helpFor(c, text(a.q, 200)) }; },
  },
  get_plans: {
    roles: ['admin', 'barber'], about: 'الباقات وأسعارها وحدودها والعرض الحالي.',
    async run(c) {
      const rows = list(await rpc<unknown>(c, 'plans_public', c.shop ? { p_shop: c.shop.id } : {}));
      return { data: { my_plan: c.shop?.plan ?? undefined, plans: rows.map((x) => ({ ...pick(x, ['name', 'monthly_tickets', 'max_staff', 'max_chairs', 'trial']), month: pick(x.month, ['egp', 'intro_egp', 'intro_pct']), year: pick(x.year, ['egp']) })) } };
    },
  },
};

const words = (s: string) => s.replace(/[\u064B-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
/** The help answers that share the most words with the question. shortcut: word match, use Postgres full-text past ~200 answers. */
export async function helpFor(c: Ctx, q: string): Promise<{ q: string; a: string }[]> {
  const ask = words(q);
  const rows = list(await rpc<unknown>(c, 'faq_list', { p_audience: c.role === 'barber' ? 'barber' : 'customer', p_plan: null }));
  return rows.map((f) => {
    const title = words(String(f.q_ar ?? '') + ' ' + String(f.q_en ?? '')), body = words(String(f.a_ar ?? '') + ' ' + String(f.a_en ?? ''));
    return { f, hit: ask.reduce((t, w) => t + (title.includes(w) ? 3 : body.includes(w) ? 1 : 0), 0) };
  }).filter((x) => x.hit > 0).sort((x, y) => y.hit - x.hit).slice(0, 4).map(({ f }) => ({ q: String(f.q_ar), a: String(f.a_ar) }));
}

const allowed = (c: Ctx, name: string): Tool | null => {
  const x = Object.hasOwn(TOOLS, name) ? TOOLS[name] : null;
  return x && x.roles.includes(c.role) && (!x.perm || c.role !== 'admin' || c.perms.includes(x.perm)) ? x : null;
};

export const toolSpecs = (c: Ctx): ToolSpec[] => Object.keys(TOOLS).flatMap((name) => {
  const x = allowed(c, name);
  return x ? [{ type: 'function' as const, function: { name, description: x.about, parameters: { type: 'object', required: x.need ?? [],
    properties: Object.fromEntries(Object.entries(x.params ?? {}).map(([k, d]) => [k, { type: d.startsWith('number') ? 'number' : 'string', description: d }])) } } }] : [];
});

/** Runs one tool the model asked for. The role is checked here again: a model can ask for a name it was never given. */
export async function runTool(c: Ctx, name: string, rawArgs: string): Promise<Out> {
  const x = allowed(c, name);
  if (!x) throw new ToolError('الأداة دي مش متاحة للحساب ده.');
  let args: J;
  try { args = obj(JSON.parse(rawArgs || '{}')); } catch { throw new ToolError('البيانات اللي اتبعتت للأداة مش مظبوطة.'); }
  return x.run(c, args);
}
