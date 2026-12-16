import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/**
 * R31.1 the money a shop owner sees for every plan, in the browser. Prices come only from plans_public (the plans
 * table); the first paid month shows its discount once, and a year is 10 months. Nothing is ordered: the test stops
 * at the summary before payment, and every request goes to the local fixture.
 */
const quote = (egp: number, intro: number | null) => ({ month: { egp, egp_full: egp, discount_pct: 0, intro_egp: intro, intro_pct: intro ? 50 : 0 },
  year: { egp: egp * 10, egp_full: egp * 10, discount_pct: 0 } });
const PLANS = [
  { key: 'system', name: 'سيستم', tier: 3, mode: 'system', monthly_tickets: null, ...quote(150, null) },
  { key: 'start', name: 'الأساسي', tier: 3, mode: 'simple', monthly_tickets: 500, ...quote(500, 250) },
  { key: 'pro', name: 'الاحترافي', tier: 2, mode: 'system', monthly_tickets: 2000, ...quote(1000, 500) },
  { key: 'chain', name: 'بيزنس', tier: 1, mode: 'system', monthly_tickets: null, ...quote(5000, 2500) },
];

for (const current of ['pro', 'chain'] as const) {
  test(`the ${current} owner sees every plan's month, first-month and year price`, async ({ context, page }) => {
    const ordered: unknown[] = [];
    let deal = false;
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
    const gatewayRequests: string[] = [];
    page.on('request', request => { if (request.url().includes('/api/paymob/')) gatewayRequests.push(request.url()); });
    await page.route('**/api/paymob/checkout', route => route.fulfill({ json: { available: true } }));
    await openFixture(page, '/barber');
    await expect(page.locator('.pay-methods .pay-method')).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'كارت أو محفظة', exact: true })).toHaveCount(0);
    expect(gatewayRequests).toEqual([]);
    const cards = page.locator('.plan-card');
    await expect(cards).toHaveCount(4);
    for (const p of PLANS) {
      const card = cards.filter({ has: page.locator('.plan-name', { hasText: new RegExp(`^${p.name}$`) }) });
      await expect(card.locator('.plan-price > b')).toHaveText(p.month.egp.toLocaleString('ar-EG'));
      if (p.month.intro_egp) await expect(card.locator('.plan-off')).toContainText(p.month.intro_egp.toLocaleString('ar-EG'));
      else await expect(card.locator('.plan-off')).toHaveCount(0);
    }
    // a year is 10 months, with no first-month discount
    await page.getByRole('tab', { name: /سنوي/ }).click();
    for (const p of PLANS) {
      const card = cards.filter({ has: page.locator('.plan-name', { hasText: new RegExp(`^${p.name}$`) }) });
      await expect(card.locator('.plan-price > b')).toHaveText((p.month.egp * 10).toLocaleString('ar-EG'));
      await expect(card.locator('.plan-off')).toHaveCount(0);
    }
    // #368: the cards are the picker (decision 59's question on each); only the chosen one opens with its details
    await expect(page.locator('.plan-card-body')).toHaveCount(1);
    await page.getByRole('radio', { name: /عندي أكتر من فرع/ }).click();
    const business = cards.filter({ has: page.locator('.plan-name', { hasText: /^بيزنس$/ }) });
    await expect(business.getByRole('radio')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.plan-card-body')).toHaveCount(1);
    await expect(business.locator('.plan-feats li')).not.toHaveCount(0);
    // plans, then payment with the coupon folded at its bottom, then the invite section last
    const invite = page.getByRole('heading', { name: 'ادعي محل تاني وخد شهر ببلاش' });
    await expect(invite).toBeVisible();
    const before = (a: string, b: import('@playwright/test').Locator) => b.evaluate((el, q) => !!(document.querySelector(q)!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING), a);
    expect(await before('.plan-cards', page.locator('.pay-methods'))).toBe(true);
    expect(await before('.pay-methods', page.locator('.coupon-box'))).toBe(true);
    expect(await before('.coupon-box', invite)).toBe(true);
    await expect(page.locator('.coupon-box')).not.toHaveAttribute('open', '');
    expect(ordered).toEqual([]);

    // the shop's own discount never adds to a coupon: the bigger one counts alone
    deal = true;
    await page.reload();
    const full = PLANS.find((p) => p.key === current)!.month.egp;
    const pays = (egp: number) => expect(page.locator('.desk-h', { hasText: `ادفع ${egp.toLocaleString('ar-EG')} جنيه` })).toBeVisible();
    const code = async (value: string) => { if ((await page.locator('.coupon-box').getAttribute('open')) === null) await page.locator('.coupon-box summary').click(); await page.getByRole('textbox', { name: 'كوبون كود' }).fill(value); await page.getByRole('button', { name: 'طبّق', exact: true }).click(); };
    await pays(full * 0.8);
    let release!: () => void;
    const paused = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/rpc/checkout_quote*', async route => { await paused; await route.fallback(); }, { times: 1 });
    const requested = page.waitForRequest('**/rpc/checkout_quote*');
    await code('OLD');
    await requested;
    await expect(page.locator('.pay-method').first()).toBeDisabled();
    await code('SMALL10');
    release();
    await expect(page.getByText('أكبر من الكوبون')).toBeVisible();
    await pays(full * 0.8);
    await code('BIG40');
    await pays(573); // deliberately different from browser arithmetic
    await expect(page.getByText('خصم خاص لمحلك')).toHaveCount(0);
  });
}

// Owner decision 2026-12-15: the reference is no longer a field, for either transfer method.
for (const provider of ['vodafone_cash', 'instapay'] as const) {
  test(`manual transfer proof with ${provider} needs only a sender phone and screenshot`, async ({ context, page }) => {
    const current: string = 'pro';
    const sent: unknown[] = [];
    await context.addInitScript(({ id }) => {
      localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'shop');
      sessionStorage.setItem('ehlaqly:shop-section', 'plan');
    }, { id: ID });
    await useFixture(context, 'barber', (name, route) => {
      if (name === 'submit_subscription_transfer_to') { sent.push(route.request().postDataJSON()); return route.fulfill({ json: null }); }
      const replies: Record<string, unknown> = {
        my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
          plan: current, tier: current === 'chain' ? 1 : 2, mode: 'system', plan_name: current, used: 1, limit: null }],
        shop_entitlements: { features: ['pos', 'queue', 'requests', 'stats'] },
        shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
        plans_public: PLANS,
        plan_status: { state: 'active', sub: { plan: current, cycle: 'month', status: 'active', trial_ends_at: null, period_end: '2027-01-05T00:00:00Z' },
          pending: { id: ID, plan: current, plan_name: 'الاحترافي', cycle: 'month', egp: 1000, provider, submitted_at: null, status: 'pending', created_at: '2026-12-15T00:00:00Z' }, last: [], targets: { accounts: [{ number: '01012345678', vodafone: true, instapay: true }] } },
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
    const submit = page.getByRole('button', { name: 'حوّلت، ابعت للمراجعة' });
    await expect(submit).toBeDisabled();
    await expect(page.getByText('رقم العملية (اختياري)', { exact: true })).toHaveCount(0);
    await expect(page.locator('.pay-steps').locator('xpath=..').locator('input[inputmode="numeric"]')).toHaveCount(0);
    await page.getByLabel('رقم الموبايل اللي حوّلت منه', { exact: true }).fill('01012345678');
    await expect(submit).toBeDisabled();
    await page.getByLabel('صورة التحويل (مطلوبة)', { exact: true }).setInputFiles({
      name: 'transfer.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAALklEQVR4nO3NAQ0AAAgDILV/5xvDzUEBOkldmJNVLBaLxWKxWCwWi8VisVj8NF6D6wNNapkOkAAAAABJRU5ErkJggg==', 'base64'),
    });
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ p_invoice: ID, p_payer: '01012345678', p_ref: '', p_to: '01012345678', p_image: expect.any(String) });
  });
}
