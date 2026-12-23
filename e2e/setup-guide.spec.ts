import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/** Ehlaqly 2.0 decision 43: the home shows what is left to set up, from the shop's real state; ✕ hides it and the choice is kept. */
test('the setup guide follows the shop state and stays hidden once closed', async ({ context, page }) => {
  let dismissed = false;
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'dash'); }, { id: ID });
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'shop_setup_dismiss') { dismissed = true; return route.fulfill({ json: null }); }
    if (name === 'shop_setup_get') return route.fulfill({ json: { photos: false, services: true, hours: true, team: false, profile: false, dismissed } });
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['queue', 'requests'] },
      shop_my_access: { role: 'owner', perms: ['queue'] },
      shop_desk_info: { name: 'صالون الاختبار', area: 'السويس', hours: '', offer: null, services: [], barbers: [], photos: [] },
      shop_unbilled_history: { rows: [], hasMore: false },
      shop_dashboard: { day: '2026-12-04', sales: { invoices: 0, total: 0, by_kind: { service: 0, product: 0, drink: 0, custom: 0 } },
        bookings: 0, served: 0, waiting: 0, requests: 0, free_slots: 0, next_free: null, upcoming: [], low_stock: [] },
      shop_home_numbers: null, shop_approval_info: null, shop_home_status: null,
      // Visiting the editor also mounts referrals and the owner profile; use their real response shapes.
      shop_referrals: { code: 'FIXTURE', rewards_on: false, joined: 0, qualified: 0, counted: 0, toward: 0, months: 0, used: 0, available: 0, next_pct: 0, rewards: [] },
      shop_team: { members: [] },
      shop_hours_get: Array.from({ length: 7 }, (_, dow) => ({ dow, opens: '12:00', closes: '00:00', closed: false })),
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const guide = page.getByRole('heading', { name: 'كمّل إعداد محلك' });
  await expect(guide).toBeVisible();
  await expect(page.getByText(/جاهز 2 من 5|جاهز ٢ من ٥/)).toBeVisible();
  const setup = page.getByRole('region', { name: 'كمّل إعداد محلك' });
  await expect(setup.getByRole('progressbar')).toHaveAttribute('value', '2');
  await expect(setup.getByRole('progressbar')).toHaveAttribute('max', '5');
  await expect(setup.getByRole('button').filter({ hasText: 'كمّل الخطوة' })).toHaveCount(2);
  // No photo yet: that step is the first and the widest one, with its own words.
  const lead = setup.locator('[data-setup-state]').first();
  await expect(lead).toContainText('ضيف صورة');
  await expect(lead).toContainText('الزبون بيشوف صورة المحل قبل ما يحجز.');
  const leadBox = (await lead.boundingBox())!, nextBox = (await setup.locator('[data-setup-state]').nth(1).boundingBox())!;
  expect(leadBox.width).toBeGreaterThan(nextBox.width * 1.5);
  expect(nextBox.y).toBeGreaterThanOrEqual(leadBox.y + leadBox.height);
  await expect(setup.getByRole('button').filter({ hasText: 'الإعداد مكتمل' })).toHaveCount(2);
  for (const tile of await setup.locator('[data-setup-state]').all()) {
    const box = await tile.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(132);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(setup.getByRole('button', { name: /صور المحل/ })).toBeVisible();
  expect(await setup.locator('[data-setup-state]').evaluateAll(tiles => tiles.every(tile => {
    const r = tile.getBoundingClientRect();
    return r.left >= 0 && r.right <= window.innerWidth;
  }))).toBe(true);
  // The editor now loads in its own chunk; the setup tile must still open its photo section.
  await setup.getByRole('button', { name: /صور المحل/ }).click();
  await expect(page.getByRole('tab', { name: 'بيانات المحل', exact: true }).first()).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#setup-photos')).toBeVisible();
  await expect(page.locator('#setup-photos')).toBeInViewport();
  await page.reload(); // fixture restores the dashboard tab on startup
  await expect(guide).toBeVisible();
  await page.getByRole('button', { name: 'اقفل قائمة الإعداد' }).click();
  await expect(guide).toHaveCount(0);
  expect(dismissed).toBe(true);
  await page.reload();
  await expect(page.locator('main')).toBeVisible();
  await expect(guide).toHaveCount(0);
});

test('a shop that has a photo sees a normal, finished photo step', async ({ context, page }) => {
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'dash'); }, { id: ID });
  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_setup_get: { photos: true, services: true, hours: true, team: false, profile: false, dismissed: false },
      shop_entitlements: { features: ['queue', 'requests'] }, shop_my_access: { role: 'owner', perms: ['queue'] },
      shop_desk_info: { name: 'صالون الاختبار', area: 'السويس', hours: '', offer: null, services: [], barbers: [], photos: ['https://example.test/a.jpg'] },
      shop_unbilled_history: { rows: [], hasMore: false },
      shop_dashboard: { day: '2026-12-04', sales: { invoices: 0, total: 0, by_kind: { service: 0, product: 0, drink: 0, custom: 0 } },
        bookings: 0, served: 0, waiting: 0, requests: 0, free_slots: 0, next_free: null, upcoming: [], low_stock: [] },
      shop_home_numbers: null, shop_approval_info: null, shop_home_status: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const setup = page.getByRole('region', { name: 'كمّل إعداد محلك' });
  await expect(setup.getByRole('button', { name: /صور المحل/ })).toContainText('الإعداد مكتمل');
  await expect(setup.getByText('ضيف صورة')).toHaveCount(0);
});
