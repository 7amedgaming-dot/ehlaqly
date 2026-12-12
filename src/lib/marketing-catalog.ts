export type MarketingTier = 'START' | 'GROWTH' | 'PRO';

export const SOCIAL_PACKAGES = [
  { tier: 'START', monthlyPrice: 1500, designs: 10, content: 10, stories: 10, edits: 0, strategy: false, ugc: 0, verifiedBenefit: false },
  { tier: 'GROWTH', monthlyPrice: 3000, designs: 20, content: 20, stories: 20, edits: 2, strategy: true, ugc: 0, verifiedBenefit: false },
  { tier: 'PRO', monthlyPrice: 5000, designs: 30, content: 30, stories: 30, edits: 4, strategy: true, ugc: 1, verifiedBenefit: true },
] as const;

export const MARKETING_PACKAGES = SOCIAL_PACKAGES.map((p, i) => {
  const advertisingValue = [1500, 3000, 10000][i];
  return { ...p, advertisingValue, monthlyPrice: p.monthlyPrice + advertisingValue };
});

export const DAILY_AD_BUDGETS = [150, 200, 250, 500] as const;
export const AD_DURATIONS = [3, 5, 7, 10, 15, 30] as const;

// Integer piastres. Proposed pricing rules, not a checkout authorization.
export function quoteAdvertising(dailyEgp: number, days: number) {
  if (!Number.isSafeInteger(dailyEgp) || dailyEgp < 150 || dailyEgp > 100000 ||
      !Number.isSafeInteger(days) || days < 3 || days > 365) throw new RangeError('Invalid campaign budget or duration');
  const budget = dailyEgp * days * 100;
  const tiers = [[500000, 30], [500000, 20], [1000000, 15], [1000000, 10], [Infinity, 5]];
  let left = budget, commission = 0;
  for (const [capacity, rate] of tiers) {
    const amount = Math.min(left, capacity);
    commission += Math.round(amount * rate / 100);
    left -= amount;
    if (left === 0) break;
  }
  const discount = Math.round(commission * 30 / 100);
  const tax = Math.round(budget * 14 / 100);
  return { budget, commission, discount, finalCommission: commission - discount, tax, total: budget + commission - discount + tax };
}
