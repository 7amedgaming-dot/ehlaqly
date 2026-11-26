/**
 * What each kind of shop can open on the barber desk. One source for the desk's tabs (barber/page.tsx
 * `show`) and the plan comparison table (Subscribe), so the table can't promise something the desk hides.
 *  - «محل بسيط» (mode simple): requests on the phone, the numbers, the shop page.
 *  - «محل بسيستم» / «محل كبير» (mode system): everything; «تخصيص» only for «محل كبير» (tier 1).
 */
export type DeskSection = 'requests' | 'shop' | 'stats' | 'pos' | 'queue' | 'accounts' | 'report' | 'invoices'
  | 'customers' | 'services' | 'products' | 'drinks' | 'home' | 'custom';

export function deskAllows(mode: string, tier: number, k: DeskSection): boolean {
  if (mode === 'simple') return k === 'requests' || k === 'shop' || k === 'stats' || k === 'home';
  if (k === 'custom') return tier === 1;
  return true;
}

/** The comparison rows: plain words, each tied to the desk sections it needs. */
export const FEATURE_ROWS: { label: string; needs: DeskSection[] }[] = [
  { label: 'الطلبات على موبايلك، تقبل وتكلّم الزبون', needs: ['requests'] },
  { label: 'أرقام اليوم والشهر', needs: ['stats'] },
  { label: 'الحلاقة في البيت', needs: ['home'] },
  { label: 'بيع وفاتورة للزبون', needs: ['pos', 'invoices'] },
  { label: 'الدور والكراسي على الشاشة', needs: ['queue'] },
  { label: 'الحسابات والتقارير', needs: ['accounts', 'report'] },
  { label: 'الزباين والمنتجات والمشروبات', needs: ['customers', 'products', 'drinks'] },
  { label: 'تخصيص شكل المحل والفاتورة', needs: ['custom'] },
];

export const hasFeature = (mode: string, tier: number, needs: DeskSection[]) => needs.every((k) => deskAllows(mode, tier, k));
