import { expect, test, type BrowserContext } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/** Extra bookings (#501): the owner picks a quantity, pays by transfer, and sees the review state. All requests stay in the local fixture. */
const quote = (egp: number) => ({ month: { egp, egp_full: egp, discount_pct: 0 }, year: { egp: egp * 10, egp_full: egp * 10, discount_pct: 0 } });
const OPTIONS = [{ quantity: 10, egp: 100 }, { quantity: 25, egp: 200 }];
const TARGETS = { vodafone: '01012345678', accounts: [{ number: '01012345678', vodafone: true }] };
const num = (x: number) => x.toLocaleString('ar-EG');

function useAddonFixture(context: BrowserContext, state: { extra?: number; available: boolean; pending: Record<string, unknown> | null }, calls: { name: string; body: Record<string, unknown> }[]) {
  const tab = context.addInitScript(({ id }) => {
    localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'shop');
    sessionStorage.setItem('ehlaqly:shop-section', 'plan');
  }, { id: ID });
  const replies = useFixture(context, 'barber', (name, route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (name === 'quota_addon_order') {
      calls.push({ name, body });
      state.pending = { id: ID, kind: 'quota_addon', plan: 'plus', cycle: 'month', egp: 200, provider: body.p_method, submitted_at: null, status: 'pending',
        created_at: '2026-12-16T00:00:00Z', quantity: body.p_quantity, cycle_end_exclusive: '2027-01-05' };
      return route.fulfill({ json: state.pending });
    }
    if (name === 'submit_subscription_transfer_to') {
      calls.push({ name, body });
      state.pending = { ...state.pending, submitted_at: '2026-12-16T01:00:00Z' };
      return route.fulfill({ json: null });
    }
    const answers: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'plus', tier: 2, mode: 'system', plan_name: 'بلس', used: 290, limit: 300 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests', 'stats'] }, shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
      checkout_quote: { ...quote(1000).month, payable: 1000 },
      plans_public: [{ key: 'plus', name: 'بلس', tier: 2, mode: 'system', monthly_tickets: 300, ...quote(1000) }],
      plan_status: { state: 'active', sub: { plan: 'plus', cycle: 'month', status: 'active', trial_ends_at: null, period_end: '2027-01-05T00:00:00Z' },
        pending: null, last: [], targets: TARGETS },
      quota_addon_status: state.available || state.pending ? { available: state.available, used: 290, capacity: 300 + (state.extra ?? 0), extra: state.extra ?? 0, cycle_end_exclusive: '2027-01-05',
        options: OPTIONS, pending: state.pending, targets: TARGETS } : { available: false, pending: null },
      shop_branches: null, plan_payment_history: { items: [], more: false },
      shop_referrals: { code: 'FIXTURE', rewards_on: true, joined: 0, qualified: 0, counted: 0, toward: 0, months: 0, used: 0, available: 0, next_pct: 0, rewards: [] },
      shop_invite_info: { code: 'FIXTURE', rewards_on: true, invitee_months: 1, referred_by: null, my_months: null, rewarded: false, invited: 0, invited_paid: 0 },
      shop_state: { chairs: [], queue: [] }, shop_requests: [], shop_accepted: [], shop_desk_info: { name: 'صالون الاختبار', services: [], barbers: [] },
      shop_dashboard: { day: '2026-12-05', sales: { invoices: 0, total: 0, by_kind: { service: 0, product: 0, drink: 0, custom: 0 } },
        bookings: 0, served: 0, waiting: 0, requests: 0, free_slots: 0, next_free: null, upcoming: [], low_stock: [] },
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null, desk_favorites_get: [],
    };
    return Object.hasOwn(answers, name) ? route.fulfill({ json: answers[name] }) : undefined;
  });
  return Promise.all([tab, replies]);
}

test('the owner of a paid V2 shop orders extra bookings and sends the transfer', async ({ context, page }) => {
  const calls: { name: string; body: Record<string, unknown> }[] = [];
  const state = { available: true, pending: null, extra: 0 };
  await useAddonFixture(context, state, calls);
  await openFixture(page, '/barber');
  const card = page.locator('#quota-addon');
  await expect(card).toContainText(`استخدمت ${num(290)} من ${num(300)} حجز`);
  await expect(card.locator('.pay-method')).toHaveCount(0);
  await card.getByRole('button', { name: `${num(25)} حجز · ${num(200)} جنيه` }).click();
  await expect(card.getByRole('button', { name: 'إنستاباي' })).toBeDisabled();   // no InstaPay account in this fixture
  await card.getByRole('button', { name: 'فودافون كاش أو محفظة' }).click();
  await expect(card.locator('.order-sum')).toContainText(`${num(25)} حجز إضافي`);
  expect(calls[0]).toEqual({ name: 'quota_addon_order', body: { p_shop: ID, p_quantity: 25, p_method: 'vodafone_cash' } });
  await card.getByLabel('رقم الموبايل اللي حوّلت منه', { exact: true }).fill('01012345678');
  await card.getByLabel('صورة التحويل (مطلوبة)', { exact: true }).setInputFiles({
    name: 'transfer.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAALklEQVR4nO3NAQ0AAAgDILV/5xvDzUEBOkldmJNVLBaLxWKxWCwWi8VisVj8NF6D6wNNapkOkAAAAABJRU5ErkJggg==', 'base64'),
  });
  await card.getByRole('button', { name: 'حوّلت، ابعت للمراجعة' }).click();
  await expect(card).toContainText('بنراجع دفعتك');
  state.pending = null;
  state.extra = 25;
  await card.getByRole('button', { name: 'حدّث البيانات' }).click();
  await expect(card).toContainText(`استخدمت ${num(290)} من ${num(325)} حجز`);
  await expect(card).not.toContainText('بنراجع دفعتك');
  expect(calls).toHaveLength(2);
  expect(calls[1]).toMatchObject({ name: 'submit_subscription_transfer_to', body: { p_invoice: ID, p_payer: '01012345678' } });
  await expect(page.locator('.plan-card')).toHaveCount(1);   // the plan section is not replaced by the add-on order
});

test('a shop that cannot order extra bookings sees no add-on section', async ({ context, page }) => {
  await useAddonFixture(context, { available: false, pending: null }, []);
  await openFixture(page, '/barber');
  await expect(page.locator('.plan-card')).toHaveCount(1);
  await expect(page.locator('#quota-addon')).toHaveCount(0);
});
