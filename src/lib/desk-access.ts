import type { Go } from '@/components/barber/Dashboard';

export function deskAllows(plan: { mode: string; tier: number }, section: Go) {
  if (plan.mode === 'simple') return section === 'requests' || section === 'shop';
  return section !== 'custom' || plan.tier === 1;
}
