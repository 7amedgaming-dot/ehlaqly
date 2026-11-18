import { call } from './sb';
import type { PlanCycle, PlanKey } from './types';

type PublicPlan = {
  key: PlanKey;
  month: { egp_full: number | null };
  year: { egp_full: number | null };
};

export function getPublicPlanPrices() {
  return call<PublicPlan[]>('plans_public', { p_shop: null });
}

export function publicPlanPrice(plans: PublicPlan[], key: PlanKey, cycle: PlanCycle) {
  const amount = plans.find((p) => p.key === key)?.[cycle].egp_full;
  if (amount == null) return 'السعر غير متاح حاليًا';
  const period = cycle === 'month' ? 'الشهر' : 'السنة';
  return `${amount.toLocaleString('ar-EG')} جنيه في ${period}`;
}
