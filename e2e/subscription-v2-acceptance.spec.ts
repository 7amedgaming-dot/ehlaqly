import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

const quote = (egp: number, intro: number | null) => ({
  month: { egp, egp_full: egp, discount_pct: 0, intro_egp: intro, intro_pct: intro ? 50 : 0 },
  year: { egp: egp * 10, egp_full: egp * 10, discount_pct: 0 }
});
const PLANS = [
  { key: 'startup', name: 'Startup', tier: 3, mode: 'simple', monthly_tickets: 30, ...quote(300, 150) },
  { key: 'start', name: 'Basic', tier: 3, mode: 'simple', monthly_tickets: 100, ...quote(450, 250) },
  { key: 'plus', name: 'Plus', tier: 2, mode: 'system', monthly_tickets: 300, ...quote(850, 500) },
  { key: 'pro', name: 'Pro', tier: 2, mode: 'system', monthly_tickets: 1000, ...quote(1600, 1000) },
  { key: 'chain', name: 'Business', tier: 1, mode: 'system', monthly_tickets: 1000, ...quote(3750, 2500) },
  { key: 'system', name: 'System', tier: 3, mode: 'system', monthly_tickets: null, ...quote(150, null) },
];

test('V2 displays all six plans and their monthly and annual prices', async ({ context, page }) => {
    const current: string = 'pro';
    const ordered: unknown[] = [];
    const deal = false;
    await context.addInitScript(({ id }) => {
      localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'shop');
      sessionStorage.setItem('ehlaqly:shop-section', 'plan');
    }, { id: ID });
    await useFixture(context, 'barber', (name, route) => {
      if (name === 'checkout_quote') {
        const { p_plan, p_cycle, p_code } = route.request().postDataJSON();
        const plan = PLANS.find(p => p.key === p_plan)!;
        const q = p_cycle === 'month' ? plan.month : plan.year;
        const big = p_code === 'BIG40';
        return route.fulfill({ json: { ...q, base_egp: q.egp, shop_pct: deal ? 20 : null, deal_wins: deal && !big,
          payable: big ? 573 : deal ? q.egp * 0.8 : q.egp,
          coupon: p_code ? { code: p_code, kind: 'pct', pct: big ? 40 : 10 } : null } });
      }
      if (name === 'plan_order') { ordered.push(route.request().postDataJSON()); return route.fulfill({ json: null }); }
      const replies: Record<string, unknown> = {
        my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
          plan: current, tier: current === 'chain' ? 1 : 2, mode: 'system', plan_name: current, used: 1, limit: null }],
        shop_entitlements: { features: ['pos', 'queue', 'requests', 'stats'] },
        shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
        // the shop's own 20% on a month (plan_quote_for): base_egp is the price without it
        plans_public: deal ? PLANS.map((p) => ({ ...p, month: { ...p.month, egp: p.month.egp * 0.8, base_egp: p.month.egp, shop_pct: 20, discount_pct: 20, intro_egp: null } })) : PLANS,
        plan_status: { state: 'active', sub: { plan: current, cycle: 'month', status: 'active', trial_ends_at: null, period_end: '2027-01-05T00:00:00Z' },
          pending: null, last: [], targets: { vodafone: '01012345678', instapay: 'ehlaqly@instapay' } },
        shop_branches: null, shop_referrals: { code: 'FIXTURE', rewards_on: true, joined: 0, qualified: 0, counted: 0, toward: 0, months: 0, used: 0, available: 0, next_pct: 0, rewards: [] }, plan_payment_history: { items: [], more: false },
        shop_invite_info: { code: 'FIXTURE', rewards_on: true, invitee_months: 1, referred_by: null, my_months: null, rewarded: false, invited: 2, invited_paid: 1 },
        shop_state: { chairs: [], queue: [] }, shop_requests: [], shop_accepted: [],
        shop_desk_info: { name: 'صالون الاختبار', services: [], barbers: [] },
        shop_dashboard: { day: '2026-12-05', sales: { invoices: 0, total: 0, by_kind: { service: 0, product: 0, drink: 0, custom: 0 } },
          bookings: 0, served: 0, waiting: 0, requests: 0, free_slots: 0, next_free: null, upcoming: [], low_stock: [] },
        shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null, desk_favorites_get: [],
      };
      return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
    });

    await openFixture(page, '/barber');
    const cards = page.locator('.plan-card');
    await expect(cards).toHaveCount(6);
    for (const p of PLANS) {
      const card = cards.filter({ has: page.locator('.plan-name', { hasText: new RegExp('^' + p.name + '$') }) });
      await expect(card.locator('.plan-price > b')).toHaveText(p.month.egp.toLocaleString('ar-EG'));
      if (p.month.intro_egp) await expect(card.locator('.plan-off')).toContainText(p.month.intro_egp.toLocaleString('ar-EG'));
      else await expect(card.locator('.plan-off')).toHaveCount(0);
      await card.getByRole('radio').click();
      await expect(card.getByRole('radio')).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('.plan-card-body')).toHaveCount(1);
    }
    await page.getByRole('tab').nth(1).click();
    for (const p of PLANS) {
      const card = cards.filter({ has: page.locator('.plan-name', { hasText: new RegExp('^' + p.name + '$') }) });
      await expect(card.locator('.plan-price > b')).toHaveText(p.year.egp.toLocaleString('ar-EG'));
      await expect(card.locator('.plan-off')).toHaveCount(0);
    }
    expect(ordered).toEqual([]);
});

