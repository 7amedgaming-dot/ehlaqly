import { expect, test } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { ID, openFixture, useFixture } from './fixtures';

/** L05-20: what a screen reader and a keyboard need from the page structure. */
for (const path of ['/login', '/admin/login']) {
  test(`«تخطّى للمحتوى» reaches the content on ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.locator('.skip-link')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
  });
}

test('the admin sections are a menu with the open one marked, and each has a heading', async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['stats', 'shops.read'], aal: 'aal2', mfa_enrolled: true, mfa_required: false, aal_ok: true, recent_mfa: true } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin#shops');
  const menu = page.getByRole('navigation', { name: 'أقسام الإدارة' });
  await expect(menu.locator('[aria-current="page"]')).toHaveText('المحلات');
  await expect(page.getByRole('heading', { level: 1, name: 'المحلات' })).toHaveCount(1);
  await menu.getByRole('button', { name: 'متابعة المحلات' }).click();
  await expect(menu.locator('[aria-current="page"]')).toHaveText('متابعة المحلات');
  await expect(page.getByRole('heading', { level: 1, name: 'متابعة المحلات' })).toHaveCount(1);
});

test('a desk screen without the shop header still has one heading', async ({ context, page }) => {
  await context.addInitScript((id) => localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'queue'), ID);
  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests'] }, shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
      shop_state: { chairs: [], queue: [] }, shop_home_status: null, shop_setup_get: null, shop_approval_info: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
});
