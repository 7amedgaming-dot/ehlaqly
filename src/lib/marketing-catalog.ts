// What each marketing package contains. Prices come only from the server (marketing_offers_list, table marketing_offers).
export const SOCIAL_PACKAGES = [
  { tier: 'START', designs: 10, content: 10, stories: 10, edits: 0, strategy: false, ugc: 0, verifiedBenefit: false },
  { tier: 'GROWTH', designs: 20, content: 20, stories: 20, edits: 2, strategy: true, ugc: 0, verifiedBenefit: false },
  { tier: 'PRO', designs: 30, content: 30, stories: 30, edits: 4, strategy: true, ugc: 1, verifiedBenefit: true },
] as const;

// shortcut: the advertising share of each full-marketing bundle stays here; move it to marketing_offers if the admin starts editing bundle prices.
export const BUNDLE_AD_VALUE: Record<string, number> = { START: 1500, GROWTH: 3000, PRO: 10000 };

export type MarketingOffer = { key: string; kind: 'social' | 'bundle'; tier: string; price_egp: number; duration_days: number };
export type MarketingOrder = MarketingOffer & {
  id: string; ref: string; offer_key: string; note: string | null; created_at: string;
  status: 'new' | 'awaiting_payment' | 'in_progress' | 'done' | 'cancelled'; payment_status: 'unpaid' | 'paid' | 'refunded';
  starts_on: string | null; ends_on: string | null;
};

export const ORDER_STATUS: Record<MarketingOrder['status'], [string, string]> = {
  new: ['جديد', 'New'], awaiting_payment: ['مستني الدفع', 'Awaiting payment'], in_progress: ['شغالين عليه', 'In progress'],
  done: ['خلص', 'Done'], cancelled: ['اتلغى', 'Cancelled'],
};
export const PAYMENT_STATUS: Record<MarketingOrder['payment_status'], [string, string]> = {
  unpaid: ['لسه', 'Not paid'], paid: ['اتسجل', 'Paid'], refunded: ['اترجع', 'Refunded'],
};

/** The WhatsApp message for an order: reference, package, final price, duration. No personal data. */
export function orderMessage(o: Pick<MarketingOrder, 'ref' | 'kind' | 'tier' | 'price_egp' | 'duration_days'>, en: boolean) {
  const kind = o.kind === 'bundle' ? (en ? 'Full marketing' : 'تسويق شامل') : (en ? 'Social media' : 'إدارة صفحات');
  return en
    ? `Hello MEDIA ZONE, I placed Ehlaqly marketing order ${o.ref}: ${kind} ${o.tier} — ${o.price_egp} EGP — ${o.duration_days} days.`
    : `أهلاً بفريق MEDIA ZONE، عملت طلب تسويق من إحلقلي رقم ${o.ref}: ${kind} ${o.tier} — ${o.price_egp} جنيه — ${o.duration_days} يوم.`;
}
