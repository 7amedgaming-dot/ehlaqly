export const SOCIAL_PACKAGES = [
  { tier: 'START', monthlyPrice: 1500, designs: 10, content: 10, stories: 10, edits: 0, strategy: false, ugc: 0, verifiedBenefit: false },
  { tier: 'GROWTH', monthlyPrice: 3000, designs: 20, content: 20, stories: 20, edits: 2, strategy: true, ugc: 0, verifiedBenefit: false },
  { tier: 'PRO', monthlyPrice: 5000, designs: 30, content: 30, stories: 30, edits: 4, strategy: true, ugc: 1, verifiedBenefit: true },
] as const;

export const MARKETING_PACKAGES = SOCIAL_PACKAGES.map((p, i) => {
  const advertisingValue = [1500, 3000, 10000][i];
  return { ...p, advertisingValue, monthlyPrice: p.monthlyPrice + advertisingValue };
});
