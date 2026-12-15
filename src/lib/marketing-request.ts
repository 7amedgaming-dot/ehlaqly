import { SOCIAL_PACKAGES, MARKETING_PACKAGES } from './marketing-catalog';
import { PROMOTION_PACKAGES } from './promotion-catalog';

export type MarketingRequestInput =
  | { kind: 'social' | 'bundle'; tier: string }
  | { kind: 'promotion'; packageKey: string };

type MarketingRequestQuote = {
  kind: MarketingRequestInput['kind'];
  packageKey: string;
  currency: 'EGP';
  amountPiastres: number;
  durationDays: number;
  estimateOnly: true;
};

// Shared validation for a future server-owned order creation path.
// Never use a client-provided price, payment status or entitlement.
export function buildMarketingRequestQuote(input: unknown): MarketingRequestQuote {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RangeError('Invalid marketing request');
  const x = input as Record<string, unknown>;
  if (x.kind === 'social' || x.kind === 'bundle') {
    const packages = x.kind === 'social' ? SOCIAL_PACKAGES : MARKETING_PACKAGES;
    const p = packages.find(p => p.tier === x.tier);
    if (!p) throw new RangeError('Unknown package');
    return { kind: x.kind, packageKey: p.tier, currency: 'EGP', amountPiastres: p.monthlyPrice * 100, durationDays: 30, estimateOnly: true };
  }
  if (x.kind === 'promotion') {
    const p = PROMOTION_PACKAGES.find(p => p.key === x.packageKey);
    if (!p) throw new RangeError('Unknown promotion');
    return { kind: 'promotion', packageKey: p.key, currency: 'EGP', amountPiastres: p.price * 100, durationDays: p.adDays || 30, estimateOnly: true };
  }
  throw new RangeError('Unknown request kind');
}
