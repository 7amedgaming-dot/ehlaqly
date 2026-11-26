/**
 * The barber's QR / shop link brings a customer (احلقلي's QR referrals): the shop page opened with
 * «?r=1» remembers that shop on this device; once the person has an account, ReferralClaim tells the
 * database (referral_claim), which decides whether it counts. Kept 30 days; the first shop wins.
 */
export const REF_KEY = 'ehlaqly:ref';
const DAYS_30 = 30 * 86400000;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** On the shop page: remember the shop if the visit came from its QR or link and nothing is remembered yet. */
export function rememberRef(store: Store, shopId: string, search: string, now = Date.now()): boolean {
  if (new URLSearchParams(search).get('r') !== '1') return false;
  const cur = readRef(store, now);
  if (cur) return false;
  store.setItem(REF_KEY, JSON.stringify({ shop: shopId, at: now }));
  return true;
}

/** The remembered shop, or null (expired or none). */
export function readRef(store: Store, now = Date.now()): string | null {
  try {
    const v = JSON.parse(store.getItem(REF_KEY) || 'null') as { shop?: string; at?: number; done?: boolean } | null;
    if (!v?.shop || v.done || !v.at || now - v.at > DAYS_30) return null;
    return v.shop;
  } catch { return null; }
}

/** After telling the database (whatever it answered), never again from this device. */
export function markRefDone(store: Store, shopId: string, now = Date.now()) {
  store.setItem(REF_KEY, JSON.stringify({ shop: shopId, at: now, done: true }));
}
