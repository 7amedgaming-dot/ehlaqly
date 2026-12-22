import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

// Owner 2026-12-22: today at a glance (sales, progress, chairs), and «سوّق لمحلك» from the home, the sidebar and «المزيد».
const offers = [
  { key: 'social_start', kind: 'social', tier: 'START', price_egp: 3000, duration_days: 30 },
  { key: 'social_growth', kind: 'social', tier: 'GROWTH', price_egp: 5000, duration_days: 30 },
  { key: 'bundle_start', kind: 'bundle', tier: 'START', price_egp: 6000, duration_days: 30, ad_value_egp: 2000 },
];

function useMarketingFixture(context: Parameters<typeof useFixture>[0], role: 'owner' | 'barber') {
  return Promise.all([context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'dash'); }, { id: ID }), useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'mk', name: 'صالون التسويق', is_verified: true, is_open: true, owner: role === 'owner', state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 100 }],
      shop_entitlements: { features: ['queue', 'requests', 'pos'] },
      shop_my_access: { role, perms: ['queue', 'pos'] },
      shop_state: { chairs: [
        { id: 'a', position: 0, barber: 'أحمد', status: 'free' },
        { id: 'b', position: 1, barber: 'محمد', status: 'busy', ends_at: new Date(Date.now() + 15 * 60_000).toISOString() },
      ], queue: [] },
      shop_desk_info: { name: 'صالون التسويق', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [], shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-22', sales: { invoices: 4, total: 1250, average: 312.5 }, bookings: 3, served: 4, waiting: 2, requests: 0, free_slots: 5, next_free: null,
        upcoming: [], low_stock: [] },
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
      marketing_offers_list: offers, my_marketing_orders: [],
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  })]);
}

test('owner home: today at a glance, then marketing from the home and the sidebar', async ({ context, page }) => {
  await useMarketingFixture(context, 'owner');
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await openFixture(page, '/barber');
    const home = page.locator('[data-smart-home]');
    const today = home.getByRole('region', { name: 'ملخص النهارده' });
    await expect(today.getByRole('button', { name: /مبيعات النهارده/ })).toContainText('٤ فاتورة');
    await expect(today.getByRole('progressbar', { name: 'شغل النهارده' })).toHaveAttribute('aria-valuenow', '4');
    await expect(today.getByRole('button', { name: /حالة الكراسي/ })).toContainText('فاضي ١');
    expect(await home.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/home-${width}.png`, fullPage: true });

    const promo = home.getByRole('region', { name: 'زباين أكتر لمحلك' });
    if (width > 1000) await page.locator('nav.desk-nav').getByRole('button', { name: 'سوّق لمحلك' }).click();
    else await promo.getByRole('button', { name: 'شوف باقات التسويق' }).click();
    await expect(page.getByRole('heading', { name: 'سوّق لمحلك وخلّي الزباين تيجي لك' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'GROWTH' })).toBeVisible();
    await page.getByRole('button', { name: 'تسويق شامل + إعلانات' }).click();
    await expect(page.getByRole('region', { name: 'GROWTH' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'START' })).toContainText('منها إعلانات');
    if (width > 1000) await expect(page.locator('nav.desk-nav').getByRole('button', { name: 'سوّق لمحلك' })).toHaveAttribute('aria-current', 'page');
    if (process.env.SHOT_DIR) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT_DIR}/marketing-${width}.png`, fullPage: true }); }
  }
});

test('a barber (not the owner) sees no marketing entry', async ({ context, page }) => {
  await useMarketingFixture(context, 'barber');
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFixture(page, '/barber');
  await expect(page.locator('[data-smart-home]').getByRole('region', { name: 'ملخص النهارده' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'سوّق لمحلك' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'زباين أكتر لمحلك' })).toHaveCount(0);
});

test('white text on the blue cards stays readable in dark mode', async ({ context, page }) => {
  await useMarketingFixture(context, 'owner');
  await context.addInitScript(() => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'dark', style: 'glass', look: 2, lang: 'ar' })));
  await openFixture(page, '/barber');
  // The worst contrast of white against any solid colour of the element's gradients.
  const worst = (el: Element) => Math.min(...[...getComputedStyle(el).backgroundImage.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)].map((m) => {
    const [r, g, b] = m.slice(1).map((v) => { const c = Number(v) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
  }));
  const home = page.locator('[data-smart-home]');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await home.getByRole('button', { name: /مبيعات النهارده/ }).evaluate(worst)).toBeGreaterThanOrEqual(4.5);
  await home.getByRole('button', { name: 'شوف باقات التسويق' }).click();
  expect(await page.getByRole('heading', { name: 'سوّق لمحلك وخلّي الزباين تيجي لك' }).locator('xpath=ancestor::*[contains(@class,"hero")][1]').evaluate(worst)).toBeGreaterThanOrEqual(4.5);
});
