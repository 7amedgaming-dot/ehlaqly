import { expect, test, type Browser } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

const PLAY = 'https://play.google.com/store/apps/details?id=com.ehlaqly.app';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36';

const phone = (browser: Browser, userAgent = ANDROID) =>
  browser.newContext({ userAgent, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

/** L07-03 part 2: signed-in visitors (not in the app, not on iPhone) get «احلقلي على Google Play»; «اقفل» hides it for good on this device. */
test('customer on Android sees the Google Play card in My account and can close it for good', async ({ browser }) => {
  const context = await phone(browser);
  try {
    await useFixture(context, 'customer');
    const page = await context.newPage();
    await openFixture(page, '/account');
    const card = page.getByTestId('play-banner');
    await expect(card).toBeVisible();
    await expect(card.getByRole('link', { name: 'احصل عليه من Google Play' })).toHaveAttribute('href', PLAY);
    await card.getByRole('button', { name: 'اقفل' }).click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('بياناتي الشخصية', { exact: true })).toBeVisible();
    await expect(page.getByTestId('play-banner')).toHaveCount(0);
  } finally { await context.close(); }
});

test('barber on Android sees it on the desk home', async ({ browser }) => {
  const context = await phone(browser);
  try {
    await useFixture(context, 'barber', (name, route) => {
      const replies: Record<string, unknown> = {
        my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true,
          state: 'active', plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 100 }],
        shop_desk_info: { name: 'صالون الاختبار', services: [], barbers: [], photos: [] },
        shop_entitlements: { features: ['requests', 'queue', 'pos', 'accounts', 'stock'] },
        shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
        shop_state: { chairs: [], queue: [] }, shop_dashboard: null,
        shop_team: { members: [] }, shop_setup_get: null, shop_approval_info: null, shop_home_status: null, shop_home_numbers: null,
      };
      return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
    });
    const page = await context.newPage();
    await openFixture(page, '/barber');
    await expect(page.getByTestId('play-banner')).toBeVisible();
  } finally { await context.close(); }
});

test('shown on a computer; not on iPhone or inside the Android app', async ({ browser, context, page }) => {
  await useFixture(context, 'customer');
  await openFixture(page, '/account');
  await expect(page.getByTestId('play-banner')).toBeVisible();

  const iphone = await phone(browser, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1');
  try {
    await useFixture(iphone, 'customer');
    const p = await iphone.newPage();
    await openFixture(p, '/account');
    await expect(p.getByText('بياناتي الشخصية', { exact: true })).toBeVisible();
    await expect(p.getByTestId('play-banner')).toHaveCount(0);
  } finally { await iphone.close(); }

  const app = await phone(browser);
  try {
    await useFixture(app, 'customer');
    await app.addInitScript(() => { (window as unknown as { Capacitor: object }).Capacitor = { isNativePlatform: () => true }; });
    const p = await app.newPage();
    await openFixture(p, '/account');
    await expect(p.getByText('بياناتي الشخصية', { exact: true })).toBeVisible();
    await expect(p.getByTestId('play-banner')).toHaveCount(0);
  } finally { await app.close(); }
});
