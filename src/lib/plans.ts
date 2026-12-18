import { uiLocale } from '@/lib/i18n';
/**
 * احلقلي plans, as the database returns them (plans_public). The database is the ONLY place prices and limits
 * live: table `plans` (usd, discount_pct, monthly_tickets, name, tier) × the fixed rate in plan_quote.
 * To change a price: admin dashboard «أسعار الباقات» (admin_set_plan); every screen follows.
 * The code only keeps the wording around a plan (PLAN_COPY in catalog.ts).
 */
import type { PlanKey } from './types';

/** list_egp / list_pct: the price before the plan's own discount (V2 tiered discounts), null when it has none. */
type PlanQuote = { egp: number; intro_egp: number | null; intro_pct: number; list_egp?: number | null; list_pct?: number | null };
export type PublicPlan = {
  key: PlanKey; name: string; tier: 1 | 2 | 3; mode: string; monthly_tickets: number | null;
  name_en?: string | null; icon?: string | null; max_staff?: number | null; max_chairs?: number | null;
  public_listing?: boolean; public_offer?: boolean; referral_rewards?: boolean;
  /** What the plan opens (plans.features) and its colour, both set by the admin (R5.8, R5.11). */
  features?: string[]; color?: string | null;
  /** Admin-written card text and «hide from sign-up» (Admin 2.0 §11). */
  description?: string | null; signup_hidden?: boolean;
  month: PlanQuote; year: PlanQuote;
};

/** The launch offer line with the first paid month's own amount. «بنص السعر» misled once the 50% came off the price
 * before the plan's discount (owner 2026-12-18: Basic shows 450, first paid month 250). Empty for System. */
export function launchOffer(p: PublicPlan): string {
  if (p.public_offer === false) return '';
  const { intro_pct: pct, intro_egp: intro } = p.month;
  if (!pct || intro == null) return 'أول شهر ببلاش';
  return `أول شهر ببلاش، والتاني بـ ${intro.toLocaleString(uiLocale())} جنيه`;
}

/** «لحد 2٬000 عميل في الشهر» or «عملاء من غير حد». */
export const ticketsText = (p: PublicPlan, unit = 'عميل') =>
  p.monthly_tickets ? `لحد ${p.monthly_tickets.toLocaleString(uiLocale())} ${unit} في الشهر` : `${unit === 'عميل' ? 'عملاء' : 'تذاكر'} من غير حد`;

/** The cheapest monthly price, for «من … في الشهر». */
export const cheapestMonthly = (plans: PublicPlan[]) => (plans.length ? Math.min(...plans.map((p) => p.month.egp)) : null);

/** «Ehlaqly Pro» and the like, from the database; the old tier words if a screen still has an old answer. */
export const planLabel = (p: Pick<PublicPlan, 'name_en' | 'tier'>) =>
  p.name_en || ({ 1: 'الفئة الأولى', 2: 'الفئة التانية', 3: 'الفئة التالتة' } as const)[p.tier];

/** «5 عمال · 5 كراسي» (System / Pro / Business); empty when the plan has no staff or chair limit. */
export const staffText = (p: Pick<PublicPlan, 'max_staff' | 'max_chairs'>) =>
  p.max_staff != null && p.max_chairs != null
    ? `${p.max_staff.toLocaleString(uiLocale())} عامل · ${p.max_chairs.toLocaleString(uiLocale())} كرسي`
    : '';

/** «اختيار الباقة بالسؤال» (decision 59): what the shop needs → the plan that fits; used at sign-up and in «الاشتراك». */
export const PLAN_QUESTIONS: { k: PlanKey; q: string; s: string }[] = [
  { k: 'start', q: 'عايز أستقبل حجوزات بس', s: 'محل بسيط' },
  { k: 'pro', q: 'عايز أدير محلي بالكامل', s: 'محل بسيستم' },
  { k: 'chain', q: 'عندي أكتر من فرع', s: 'محل كبير' },
  { k: 'system', q: 'عايز سيستم حسابات لمحلي بس', s: 'من غير حجوزات أونلاين' },
];

/** Landing LP3-04: the cheapest listed plan whose staff and chair limits fit a shop with `chairs` chairs
 * (each chair is one barber). System (no customer listing) and hidden plans are never suggested; null = none fits. */
export function suggestPlan(plans: PublicPlan[], chairs: number): PublicPlan | null {
  if (!Number.isInteger(chairs) || chairs < 1) return null;
  const fits = plans.filter((p) => p.key !== 'system' && p.public_listing !== false && !p.signup_hidden
    && (p.max_staff ?? Infinity) >= chairs && (p.max_chairs ?? Infinity) >= chairs);
  return fits.sort((a, b) => a.month.egp - b.month.egp)[0] ?? null;
}
