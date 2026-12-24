/**
 * What each kind of shop can open on the barber desk. One source for the desk's tabs (components/barber/desk/Desk.tsx
 * `show`) and the plan comparison table (Subscribe), so the table can't promise something the desk hides.
 *  - «محل بسيط» (mode simple): requests on the phone, the numbers, the shop page.
 *  - «محل بسيستم» / «محل كبير» (mode system): everything; «تخصيص» only for «محل كبير» (tier 1).
 */
export type DeskSection = 'requests' | 'log' | 'shop' | 'stats' | 'pos' | 'queue' | 'accounts' | 'report' | 'invoices'
  | 'customers' | 'services' | 'products' | 'drinks' | 'custom';

/** What a plan opens (plans.features, R5.8). The database checks the same list on every call. */
type PlanFeature = 'requests' | 'stats' | 'auto_accept' | 'pos' | 'queue' | 'accounts' | 'reports' | 'money'
  | 'staff' | 'stock' | 'customers' | 'custom' | 'branches';

/** The plan feature each desk section needs; null = every plan (the shop's own page and services). */
const SECTION_FEATURE: Record<DeskSection, PlanFeature | null> = {
  requests: 'requests', log: 'requests', shop: null, services: null, stats: 'stats', pos: 'pos', invoices: 'pos',
  queue: 'queue', accounts: 'accounts', report: 'reports', customers: 'customers', products: 'stock', drinks: 'stock',
  custom: 'custom',
};

/**
 * May this section open? From the plan's feature list when the desk has it (shop_entitlements / plans_public);
 * until it loads, from the old mode / tier rule so the first paint matches.
 */
export function deskAllows(mode: string, tier: number, k: DeskSection, features?: readonly string[] | null): boolean {
  if (features) { const f = SECTION_FEATURE[k]; return f === null || features.includes(f); }
  if (mode === 'simple') return k === 'requests' || k === 'log' || k === 'shop' || k === 'stats';
  if (k === 'custom') return tier === 1;
  return true;
}

/** The comparison rows: plain words, each tied to the desk sections it needs. */
export const FEATURE_ROWS: { label: string; needs: DeskSection[] }[] = [
  { label: 'الطلبات على موبايلك، تقبل وتكلّم الزبون', needs: ['requests'] },
  { label: 'أرقام اليوم والشهر', needs: ['stats'] },
  { label: 'بيع وفاتورة للزبون', needs: ['pos', 'invoices'] },
  { label: 'الدور والكراسي على الشاشة', needs: ['queue'] },
  { label: 'الحسابات والتقارير', needs: ['accounts', 'report'] },
  { label: 'الزباين والمنتجات والمشروبات', needs: ['customers', 'products', 'drinks'] },
  { label: 'تخصيص شكل المحل والفاتورة', needs: ['custom'] },
];

export const hasFeature = (mode: string, tier: number, needs: DeskSection[], features?: readonly string[] | null) =>
  needs.every((k) => deskAllows(mode, tier, k, features));

/** A button of the desk's bottom bar. */
type NavItem = { k: 'dash' | 'more' | 'requests' | 'log' | 'pos' | 'queue' | 'report'; label: string; icon: string };

/**
 * The desk's bottom bar per plan (owner's master plan §6), in screen order: the first item is on the right (Arabic).
 * The plan lists them left to right:
 *   System:          المزيد — بيع — السيستم (the queue is inside the system)
 *   Basic:           المزيد — سجل الطلبات — الطلبات
 *   Pro / Business:  المزيد — سيستم المحل — بيع — الدور — الطلبات
 */
export function deskNav(plan: string, mode: string, queue: boolean): NavItem[] {
  const more: NavItem = { k: 'more', label: 'المزيد', icon: 'sliders' };
  if (plan === 'system') return [{ k: 'dash', label: 'السيستم', icon: 'store' }, { k: 'pos', label: 'بيع', icon: 'receipt' }, more];
  if (mode === 'simple') return [{ k: 'requests', label: 'الطلبات', icon: 'bell' }, { k: 'log', label: 'سجل الطلبات', icon: 'clock' }, more];
  return [
    { k: 'requests', label: 'الطلبات', icon: 'bell' },
    queue ? { k: 'queue', label: 'الدور', icon: 'chair' } : { k: 'report', label: 'التقارير', icon: 'chart' },
    { k: 'pos', label: 'بيع', icon: 'receipt' },
    { k: 'dash', label: 'سيستم المحل', icon: 'store' },
    more,
  ];
}

/**
 * The person's own bottom bar (master plan R8.6): the sections they pinned, in their order, that they may open,
 * then «المزيد». Nothing pinned (or nothing of it allowed any more) → the plan's bar. Brand colours never change.
 */
export type BarItem = { k: string; label: string; icon: string };
export function pinNav(base: BarItem[], pins: string[], catalog: BarItem[], allowed: (k: string) => boolean): BarItem[] {
  const more = base.find((i) => i.k === 'more') ?? { k: 'more', label: 'المزيد', icon: 'sliders' };
  const picked: BarItem[] = [];
  for (const k of pins) {
    const item = catalog.find((c) => c.k === k) ?? base.find((b) => b.k === k);
    if (item && k !== 'more' && allowed(k) && !picked.some((x) => x.k === k) && picked.length < 4) picked.push(item);
  }
  return picked.length ? [...picked, more] : base;
}

/** Whether this shop participates in the customer marketplace (derived from live server features when loaded). */
export function hasMarketplace(plan: string, features?: readonly string[] | null): boolean {
  // System Only is never part of the customer marketplace, even if a stale feature list says otherwise.
  if (plan === 'system') return false;
  if (features) return features.includes('requests');
  return true;
}

/** The public welcome link targets only the owner's existing shop details, never an arbitrary desk section. */
export function wantsShopInfo(search: string, owner: boolean, allowed: boolean): boolean {
  return owner && allowed && new URLSearchParams(search).get('tab') === 'shop';
}

/** Restore an allowed page, with each plan's opening page as the fallback. */
export function deskStart(plan: string, mode: string, last: string | null, allowed: (k: string) => boolean): string {
  if (plan === 'system') return 'dash';
  if (last && last !== 'more' && allowed(last)) return last;
  return mode === 'simple' || plan === 'pro' || plan === 'plus' ? 'requests' : 'dash';
}

/** The shop's sub-sections under «إعدادات المحل»: [key, label, icon]. Phone tabs on top, sidebar on the computer. */
export function shopTabsFor(simple: boolean, owner: boolean, marketplace: boolean, audit: boolean): string[][] {
  return (simple
    ? (owner ? [['info', 'بيانات المحل', 'store'], ['services', 'الخدمات والأسعار', 'scissors'], ['team', 'الفريق', 'users'], ['me', 'ملفي', 'user'], ['plan', 'الباقة', 'wallet']] : [['info', 'بيانات المحل', 'store'], ['me', 'ملفي', 'user']])
    : owner
    ? [['info', 'بيانات المحل', 'store'], ...(marketplace ? [['offers', 'عروض', 'bell']] : []), ['team', 'الفريق', 'users'], ['me', 'الحلاقين', 'user'], ...(marketplace ? [['reviews', 'التقييمات', 'star'], ['qr', 'QR والشاشة', 'ticket']] : []), ['plan', 'الاشتراك', 'wallet']]
    : [['me', 'ملفي', 'user'], ...(marketplace ? [['reviews', 'التقييمات', 'star'], ['qr', 'QR والشاشة', 'ticket']] : []), ['info', 'بيانات المحل', 'store']]
  ).concat(!simple && audit ? [['audit', 'سجل العمليات', 'shield']] : []);
}
