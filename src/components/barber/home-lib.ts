import { uiLocale } from '@/lib/i18n';
/**
 * The barber home's numbers (master plan §7): which cards exist, the periods, the change from the period before,
 * and the subscription-end banner. The numbers and every rule come from the database (shop_home_numbers,
 * shop_home_status in migration barber_home_numbers); this file only shapes what is shown.
 */

/** Keep in sync with home_card_keys() in the migration. */
export const HOME_CARDS = [
  { k: 'sales', label: 'المبيعات', icon: 'cash' },
  { k: 'services', label: 'الخدمات', icon: 'scissors' },
  { k: 'products', label: 'المنتجات', icon: 'store' },
  { k: 'drinks', label: 'المشروبات', icon: 'drop' },
  { k: 'customers', label: 'الزباين', icon: 'users' },
  { k: 'cash', label: 'الكاش', icon: 'wallet' },
  { k: 'debts', label: 'الآجل على الزباين', icon: 'clock' },
  { k: 'expenses', label: 'المصاريف', icon: 'receipt' },
  { k: 'profit', label: 'الربح', icon: 'chart' },
] as const;
type HomeCard = (typeof HOME_CARDS)[number]['k'];

export const HOME_MODULES = [
  { k: 'summary', label: 'ملخص النهارده', hideable: true },
  { k: 'next', label: 'الزبون القادم', hideable: true },
  { k: 'quick', label: 'إجراءات سريعة', hideable: true },
  { k: 'numbers', label: 'الأرقام', hideable: true },
  { k: 'attention', label: 'محتاج اهتمامك', hideable: true },
  { k: 'chairs', label: 'الكراسي', hideable: true },
  { k: 'unbilled', label: 'خلصوا ومحتاجين فاتورة', hideable: true },
  { k: 'timeline', label: 'مواعيد النهارده', hideable: true },
  { k: 'favorites', label: 'اختصاراتك', hideable: true },
  { k: 'sections', label: 'كل الأقسام', hideable: false },
] as const;
export type HomeModuleKey = (typeof HOME_MODULES)[number]['k'];
export const HOME_MODULE_HIDEABLE = HOME_MODULES.filter((m) => m.hideable).map((m) => m.k);

type HomeNums = Record<HomeCard, number | null> & { invoices: number };
export type HomeNumbers = { from: string; to: string; prev_from: string; prev_to: string; owner: boolean; cur: HomeNums; prev: HomeNums };
export type HomeStatus = {
  visible: boolean;
  hidden_reasons: string[];
  sub: { state: string; ends_at: string | null; days_left: number | null; auto_renew: boolean } | null;
  /** the shop rules froze the shop (AC-05); only the owner gets it */
  freeze?: { kind: 'quiet' | 'reply'; can_lift: boolean; appeal: string | null; days?: number; asked?: number; missed?: number } | null;
  hide: string[];
  /** this person's own card order (R7.5); empty = the default order */
  order?: string[];
  /** this person's own Smart Home modules (package C); presentation only, never access control. */
  module_hide?: string[];
  module_order?: string[];
};

export type HomeRange = 'day' | 'week' | 'month' | 'year' | 'custom';

/** The cards in this person's order (R7.5): the saved ones first, the rest after in the default order. */
export function orderCards<T extends { k: string }>(cards: readonly T[], order: readonly string[] | null | undefined): T[] {
  const pos = new Map((order ?? []).map((k, i) => [k, i]));
  return [...cards].sort((a, b) => (pos.get(a.k) ?? 99 + cards.indexOf(a)) - (pos.get(b.k) ?? 99 + cards.indexOf(b)));
}

/** Moves one card up (-1) or down (+1) and returns the new full order. */
export function moveCard<T extends string>(keys: readonly T[], k: T, dir: -1 | 1): T[] {
  const a = [...keys]; const i = a.indexOf(k); const j = i + dir;
  if (i < 0 || j < 0 || j >= a.length) return a;
  [a[i], a[j]] = [a[j], a[i]];
  return a;
}
/** Saved module order first, then any new modules in the product's default order. */
export function orderHomeModules(order: readonly string[] | null | undefined): HomeModuleKey[] {
  const valid = new Set<string>(HOME_MODULES.map((m) => m.k));
  const saved = [...new Set((order ?? []).filter((k): k is HomeModuleKey => valid.has(k)))];
  return [...saved, ...HOME_MODULES.map((m) => m.k).filter((k) => !saved.includes(k))];
}

/** Reorders only the modules currently available to this person; inaccessible module slots stay untouched. */
export function moveHomeModule(
  order: readonly string[] | null | undefined, key: HomeModuleKey, dir: -1 | 1, available: readonly HomeModuleKey[] = HOME_MODULES.map((m) => m.k),
): HomeModuleKey[] {
  const full = orderHomeModules(order);
  const allowed = new Set(available);
  const visible = full.filter((k) => allowed.has(k));
  const moved = moveCard(visible, key, dir);
  let i = 0;
  return full.map((k) => allowed.has(k) ? moved[i++] : k);
}

/** Unknown or non-hideable modules never enter a saved hidden list. */
export function cleanHomeModuleHide(hidden: readonly string[] | null | undefined): HomeModuleKey[] {
  const allowed = new Set<string>(HOME_MODULE_HIDEABLE);
  return [...new Set((hidden ?? []).filter((k): k is HomeModuleKey => allowed.has(k)))];
}

export const HOME_RANGES: [HomeRange, string][] = [['day', 'النهارده'], ['week', 'آخر 7 أيام'], ['month', 'الشهر ده'], ['year', 'السنة دي'], ['custom', 'مدة تختارها']];

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The dates of a period ending today (Cairo day `today`, YYYY-MM-DD). A custom period is given as is. */
export function homeSpan(r: HomeRange, today: string, custom?: { from: string; to: string }) {
  if (r === 'custom' && custom) return custom;
  if (r === 'week') { const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() - 6); return { from: ymd(d), to: today }; }
  if (r === 'month') return { from: today.slice(0, 8) + '01', to: today };
  if (r === 'year') return { from: today.slice(0, 5) + '01-01', to: today };
  return { from: today, to: today };
}

/** A custom period the database accepts: both dates, in order, at most 367 days. */
export function customOk(from: string, to: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return false;
  return (Date.parse(to) - Date.parse(from)) / 86400000 <= 366;
}

/** The change from the period before: a whole percent, or «new» when there was nothing before. */
export function homeDelta(cur: number, prev: number): { dir: 'up' | 'down' | 'same'; pct: number | null } {
  if (cur === prev) return { dir: 'same', pct: 0 };
  if (prev === 0) return { dir: cur > 0 ? 'up' : 'down', pct: null };
  const pct = Math.round((Math.abs(cur - prev) / Math.abs(prev)) * 100);
  return { dir: cur > prev ? 'up' : 'down', pct };
}

/**
 * The small banner before the subscription (or the free month) ends: from 7 days left, stronger from 3, strongest
 * on the last day. Null when there is nothing to say.
 */
export function subBanner(sub: HomeStatus['sub']): { level: 'soon' | 'close' | 'last'; days: number; trial: boolean } | null {
  if (!sub || sub.days_left == null || !['trial', 'active', 'grace'].includes(sub.state) || sub.days_left > 7) return null;
  const days = sub.days_left;
  return { level: days <= 1 ? 'last' : days <= 3 ? 'close' : 'soon', days, trial: sub.state === 'trial' };
}

/** The banner's sentence (a t() key) and its number: «… بيخلص النهارده / بكرة / بعد يومين / بعد {n} أيام». */
export function subBannerText(b: { days: number; trial: boolean }): [string, { n: string } | undefined] {
  const what = b.trial ? 'الفترة المجانية بتخلص' : 'الاشتراك بيخلص';
  const when = b.days <= 0 ? 'النهارده' : b.days === 1 ? 'بكرة' : b.days === 2 ? 'بعد يومين' : 'بعد {n} أيام';
  return [`${what} ${when}.`, b.days > 2 ? { n: b.days.toLocaleString(uiLocale()) } : undefined];
}
