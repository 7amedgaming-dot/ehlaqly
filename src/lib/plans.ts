/**
 * احلقلي plans, as the database returns them (plans_public). The database is the ONLY place prices and limits
 * live: table `plans` (usd, discount_pct, monthly_tickets, name, tier) × the fixed rate in plan_quote.
 * To change a price, change the plans row (e.g. start usd 10 → 12 = 600 EGP); every screen follows.
 * The code only keeps the wording around a plan (PLAN_COPY in catalog.ts).
 */
import type { PlanKey } from './types';

export type PlanQuote = { egp: number; intro_egp: number | null; intro_pct: number };
export type PublicPlan = {
  key: PlanKey; name: string; tier: 1 | 2 | 3; mode: string; monthly_tickets: number | null;
  month: PlanQuote; year: PlanQuote;
};

/** The launch offer line, from the plan's own first-paid-month discount. */
export function launchOffer(p: PublicPlan): string {
  const pct = p.month.intro_pct;
  if (!pct) return 'أول شهر ببلاش';
  return `أول شهر ببلاش، والتاني ${pct === 50 ? 'بنص السعر' : `بخصم ${pct}%`}`;
}

/** «لحد 2٬000 عميل في الشهر» or «عملاء من غير حد». */
export const ticketsText = (p: PublicPlan, unit = 'عميل') =>
  p.monthly_tickets ? `لحد ${p.monthly_tickets.toLocaleString('ar-EG')} ${unit} في الشهر` : `${unit === 'عميل' ? 'عملاء' : 'تذاكر'} من غير حد`;

/** The cheapest monthly price, for «من … في الشهر». */
export const cheapestMonthly = (plans: PublicPlan[]) => (plans.length ? Math.min(...plans.map((p) => p.month.egp)) : null);
