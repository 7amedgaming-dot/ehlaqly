export const PROMOTION_PACKAGES = [
  { key: 'verified', name: 'VERIFIED', price: 200, verificationDays: 30, adDays: 0, scope: 'none' },
  { key: 'verified_pro', name: 'VERIFIED PRO', price: 1000, verificationDays: null, adDays: 14, scope: 'local' },
  { key: 'verified_pro_plus', name: 'VERIFIED PRO+', price: 5000, verificationDays: null, adDays: 30, scope: 'egypt' },
] as const;

// System-only shops cannot purchase visibility without an approved plan change.
export function canPreviewPromotion(owner: boolean, plan: string, ios: boolean) {
  return owner && plan !== 'system' && !ios;
}
