import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

const plans = [
  { plan: 'start', tier: 3, mode: 'simple', features: ['requests', 'stats'] },
  { plan: 'pro', tier: 2, mode: 'system', features: ['requests', 'stats', 'queue', 'pos'] },
  { plan: 'chain', tier: 1, mode: 'system', features: ['requests', 'stats', 'queue', 'pos', 'branches'] },
  { plan: 'system', tier: 2, mode: 'system', features: ['queue', 'pos'] },
];

async function shopFixture(context: Parameters<typeof useFixture>[0], plan: typeof plans[number], owner: boolean) {
  await context.addInitScript(({ id }) => {
    localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'requests');
    sessionStorage.setItem('ehlaqly:shop-section', 'plan');
  }, { id: ID });
  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner, state: 'active',
        plan: plan.plan, tier: plan.tier, mode: plan.mode, plan_name: plan.plan, used: 1, limit: 100 }],
      shop_entitlements: { features: plan.features },
      shop_my_access: { role: owner ? 'owner' : 'barber', perms: ['queue'] },
      shop_desk_info: { name: 'صالون الاختبار', area: 'السويس', hours: '', offer: null, services: [], barbers: [], photos: [] },
      shop_home_status: null, shop_approval_info: null, shop_home_numbers: null, shop_setup_get: null,
      shop_requests: [], shop_accepted: [], shop_state: { chairs: [], queue: [] },
      shop_referrals: { code: 'FIXTURE', rewards_on: false, joined: 0, qualified: 0, counted: 0, toward: 0, months: 0, used: 0, available: 0, next_pct: 0, rewards: [] },
      shop_team: { members: [] },
      shop_hours_get: Array.from({ length: 7 }, (_, dow) => ({ dow, opens: '12:00', closes: '00:00', closed: false })),
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
}

for (const plan of plans) {
  test(`welcome link: ${plan.plan} owner opens shop details instead of the saved page and subtab`, async ({ context, page }) => {
    await shopFixture(context, plan, true);
    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await openFixture(page, '/barber?tab=shop');
      await expect(page.getByRole('tab', { name: 'بيانات المحل', exact: true }).first()).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator('#setup-photos')).toBeVisible();
      await expect(page.locator('#setup-hours')).toBeVisible();
    }
  });
}

test('welcome link does not grant a worker access to the owner editor', async ({ context, page }) => {
  await shopFixture(context, plans[1], false);
  await openFixture(page, '/barber?tab=shop');
  await expect(page.locator('nav').getByRole('button', { name: 'الطلبات', exact: true }).first()).toBeVisible();
  await expect(page.locator('#setup-photos')).toHaveCount(0);
});
