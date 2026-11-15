/**
 * The barber's احلقلي subscription and the monthly ticket limit.
 *
 * Rules (product decisions):
 * - Customers never pay احلقلي. Shops pay a plan; every ticket the system creates counts once
 *   (app, QR or walk-in), one ticket per person, even if it is later cancelled or a no-show.
 * - Warn the shop at 80% and 95% of the limit. At the limit, no new tickets, but current turns keep working.
 *   Never upgrade or charge without the owner's approval.
 * - New shops get a 7-day trial (limits of «بداية»). Auto-renew only after the owner approved the amount and date.
 * - Yearly = 10 months' price for 12 months; the ticket limit still resets every month.
 * - Prices are in USD, shown with the EGP amount, the rate and its date. Each invoice keeps the rate it used.
 * - Payment success is only shown after the provider confirms it (here: the sandbox).
 */
import type { Invoice, PlanCycle, PlanKey, Shop, State, Subscription } from './types';
import { PLANS, planOf, planPrice } from './catalog';

export const DAY = 86400000;
export const TRIAL_DAYS = 7;
/** After a failed renewal, the shop keeps working this long while the payment is retried. */
export const GRACE_DAYS = 3;
/** Rate used until the admin sets one. Clearly a demo value. */
export const DEMO_FX = { egpPerUsd: 50, date: Date.UTC(2026, 10, 15), demo: true };

/** Calendar month in Cairo, e.g. "2026-11". The ticket limit resets every month, also on yearly plans. */
export function monthKey(ms: number) {
  const d = new Date(ms + 2 * 3600000); // Cairo is UTC+2
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function addPeriod(from: number, cycle: PlanCycle) {
  const d = new Date(from);
  d.setUTCMonth(d.getUTCMonth() + (cycle === 'year' ? 12 : 1));
  return d.getTime();
}

export type SubState = 'none' | 'trial' | 'active' | 'grace' | 'ended';

/** What the subscription allows right now. */
export function subState(sub: Subscription | undefined, now: number): SubState {
  if (!sub) return 'none';
  if (sub.status === 'trial') return now < (sub.trialEndsAt ?? 0) ? 'trial' : 'ended';
  if (sub.status === 'active') {
    if (now < (sub.periodEnd ?? 0)) return 'active';
    return sub.autoRenew && now < (sub.periodEnd ?? 0) + GRACE_DAYS * DAY ? 'grace' : 'ended';
  }
  return 'ended';
}

/** Monthly ticket limit; null = no limit; 0 = cannot create tickets. */
export function ticketLimit(shop: Shop, now: number): number | null {
  const st = subState(shop.sub, now);
  if (st === 'none' || st === 'ended') return 0;
  return planOf(shop.sub!.plan).bookings;
}

export function usedThisMonth(shop: Shop, now: number) {
  return shop.usage?.month === monthKey(now) ? shop.usage.count : 0;
}

/**
 * Reserve `n` tickets (a whole group at once) before creating them.
 * Returns an error for the shop, or null and counts them. Never creates part of a group.
 */
export function takeTickets(s: State, shop: Shop, n: number, now: number, push: (title: string, body: string, kind: 'warn' | 'info') => void): string | null {
  const limit = ticketLimit(shop, now);
  const used = usedThisMonth(shop, now);
  if (limit === 0) return 'اشتراك المحل في احلقلي خلص. الأدوار الحالية شغالة، بس مينفعش تضيف تذاكر جديدة قبل ما تجدد من «الاشتراك».';
  if (limit != null && used + n > limit) {
    const left = Math.max(0, limit - used);
    return left > 0
      ? `فاضل في باقتك ${left} تذكرة بس الشهر ده، والطلب محتاج ${n}. الأدوار الحالية شغالة، وتقدر ترقّي الباقة من «الاشتراك».`
      : `وصلت لحد باقتك الشهري (${limit} تذكرة). الأدوار الحالية شغالة، وتقدر ترقّي الباقة من «الاشتراك».`;
  }
  const month = monthKey(now);
  if (shop.usage?.month !== month) shop.usage = { month, count: 0 };
  const before = shop.usage.count;
  shop.usage.count += n;
  if (limit != null) {
    const crossed = (p: number) => before < limit * p && shop.usage!.count >= limit * p;
    if (crossed(0.95)) push('قرّبت تخلّص باقتك', `استخدمت ${shop.usage.count} من ${limit} تذكرة الشهر ده. لما توصل للحد مش هتقدر تضيف تذاكر جديدة.`, 'warn');
    else if (crossed(0.8)) push('استخدمت 80% من باقتك', `${shop.usage.count} من ${limit} تذكرة الشهر ده.`, 'info');
  }
  void s;
  return null;
}

/** Message a customer sees when a shop cannot take new tickets (no billing details). */
export const SHOP_FULL_FOR_CUSTOMER = 'المحل ده مش بياخد حجوزات جديدة من الأبليكيشن دلوقتي. جرّب محل تاني قريب.';

export const fxOf = (s: State) => s.fx ?? DEMO_FX;

/** Everything the owner must see before approving: dollars, pounds, the rate and its date, and when it renews. */
export function quote(s: State, key: PlanKey, cycle: PlanCycle, now: number) {
  const plan = planOf(key);
  const usd = planPrice(plan.usd, cycle);
  const fx = fxOf(s);
  return { plan, cycle, usd, egpPerUsd: fx.egpPerUsd, rateDate: fx.date, rateIsDemo: !!fx.demo, egp: Math.round(usd * fx.egpPerUsd), periodEnd: addPeriod(now, cycle) };
}

/** Start the 7-day trial for a new shop. */
export function startTrial(shop: Shop, now: number) {
  shop.sub = { plan: 'start', cycle: 'month', status: 'trial', trialEndsAt: now + TRIAL_DAYS * DAY, autoRenew: false };
}

/**
 * Owner approves a plan: creates a pending invoice with the rate used. Nothing changes until the
 * payment provider confirms it. `approved` must be true (the owner ticked the amount/renewal box).
 */
export function checkout(s: State, shop: Shop, key: PlanKey, cycle: PlanCycle, autoRenew: boolean, approved: boolean, now: number): Invoice | string {
  if (!PLANS.some((p) => p.key === key)) return 'الباقة دي مش موجودة.';
  if (!approved) return 'لازم توافق على المبلغ وموعد التجديد الأول.';
  s.invoices ??= [];
  // One pending invoice at a time per shop: retrying the same request does not create a second one.
  const open = s.invoices.find((i) => i.shopId === shop.id && i.status === 'pending');
  if (open && open.plan === key && open.cycle === cycle) return open;
  if (open) open.status = 'void';
  const q = quote(s, key, cycle, now);
  s.seq++;
  const inv: Invoice = {
    id: `inv${s.seq}`, shopId: shop.id, plan: key, cycle, usd: q.usd, egpPerUsd: q.egpPerUsd, rateDate: q.rateDate, egp: q.egp,
    status: 'pending', createdAt: now, autoRenew, provider: 'sandbox',
  };
  s.invoices.push(inv);
  return inv;
}

/**
 * The payment provider's answer (sandbox here; a signed Paymob webhook in production).
 * Only now does the plan change. Calling it twice for the same invoice does nothing the second time.
 */
export function settleInvoice(s: State, shop: Shop, invoiceId: string, ok: boolean, now: number): string | null {
  const inv = s.invoices?.find((i) => i.id === invoiceId && i.shopId === shop.id);
  if (!inv) return 'الفاتورة دي مش موجودة.';
  if (inv.status !== 'pending') return null;
  if (!ok) { inv.status = 'failed'; inv.settledAt = now; return null; }
  inv.status = 'paid';
  inv.settledAt = now;
  const st = subState(shop.sub, now);
  // A renewal or a paid plan starts after the current paid period; a trial or ended plan starts now.
  const from = (st === 'active' || st === 'grace') && shop.sub?.periodEnd ? Math.max(now, shop.sub.periodEnd) : now;
  inv.periodStart = from;
  inv.periodEnd = addPeriod(from, inv.cycle);
  shop.sub = { plan: inv.plan, cycle: inv.cycle, status: 'active', periodEnd: inv.periodEnd, autoRenew: inv.autoRenew, renewApprovedAt: inv.autoRenew ? now : undefined };
  return null;
}

/** Cancel the trial before the first charge: no new tickets after this, nothing is charged. */
export function cancelTrial(shop: Shop, now: number) {
  if (shop.sub?.status !== 'trial') return 'مفيش تجربة شغالة.';
  shop.sub = { ...shop.sub, status: 'canceled', trialEndsAt: now, autoRenew: false };
  return null;
}

/** Stop auto-renew: the plan keeps working until the end of the paid period. */
export function setAutoRenew(shop: Shop, on: boolean, approved: boolean, now: number) {
  if (!shop.sub || shop.sub.status !== 'active') return 'مفيش اشتراك مدفوع.';
  if (on && !approved) return 'لازم توافق على مبلغ التجديد وموعده.';
  shop.sub.autoRenew = on;
  shop.sub.renewApprovedAt = on ? now : undefined;
  return null;
}
