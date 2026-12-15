import { expect, it } from 'vitest';
import { campaignSummary, rewardSummary } from './admin-marketing-summary';
it('separates face value, allocation, paid and pending redemptions and respects expiry', () => {
  const row = { budget_egp: 500, allocated_egp: 300, redeemed_face_egp: 100, issued: 3, pending: 1, paid: 1, active: true, expires_at: '2027-01-01T00:00:00Z' };
  expect(campaignSummary([row, { ...row, expires_at: '2026-01-01T00:00:00Z' }], Date.parse('2026-12-15T00:00:00Z'))).toEqual({ campaigns: 2, active: 1, budget: 1000, allocated: 600, redeemed: 200, issued: 6, pending: 2, paid: 2 });
  expect(campaignSummary([], 0).issued).toBe(0);
});
it('keeps referral states separate', () => {
  expect(rewardSummary([{ status: 'applied' }, { status: 'pending' }, { status: 'refused' }, { status: 'pending' }])).toEqual({ applied: 1, pending: 2, refused: 1 });
});
