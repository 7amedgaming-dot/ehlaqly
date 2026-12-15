/** Aggregate only authorized, bounded RPC replies. Coupon face value is neither ad spend nor revenue. */
export type MarketingCampaign = { budget_egp: number; allocated_egp: number; redeemed_face_egp: number; issued: number; pending: number; paid: number; active: boolean; expires_at: string };
export type MarketingReward = { status: 'pending' | 'applied' | 'refused' };
export function campaignSummary(rows: readonly MarketingCampaign[], now: number) {
  return rows.reduce((s, row) => ({
    campaigns: s.campaigns + 1,
    active: s.active + Number(row.active && Date.parse(row.expires_at) > now),
    budget: s.budget + row.budget_egp,
    allocated: s.allocated + row.allocated_egp,
    redeemed: s.redeemed + row.redeemed_face_egp,
    issued: s.issued + row.issued,
    pending: s.pending + row.pending,
    paid: s.paid + row.paid,
  }), { campaigns: 0, active: 0, budget: 0, allocated: 0, redeemed: 0, issued: 0, pending: 0, paid: 0 });
}
export function rewardSummary(rows: readonly MarketingReward[]) {
  return rows.reduce((s, row) => {
    if (row.status === 'pending' || row.status === 'applied' || row.status === 'refused') s[row.status]++;
    return s;
  }, { pending: 0, applied: 0, refused: 0 });
}
