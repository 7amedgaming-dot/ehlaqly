import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/**
 * Ehlaqly 2.0: opening a shop in 3 steps (the shop, the place, the plan by a question). Prices come only from
 * plans_public; System is never on the free trial. Every request goes to the local fixture.
 */
const quote = (egp: number) => ({ month: { egp, egp_full: egp, discount_pct: 0, intro_egp: null, intro_pct: 0 },
  year: { egp: egp * 10, egp_full: egp * 10, discount_pct: 0 } });
const PLANS = [
  { key: 'system', name: 'سيستم', tier: 3, mode: 'system', monthly_tickets: null, public_offer: false, ...quote(150) },
  { key: 'start', name: 'الأساسي', tier: 3, mode: 'simple', monthly_tickets: 500, ...quote(500) },
  { key: 'pro', name: 'الاحترافي', tier: 2, mode: 'system', monthly_tickets: 2000, ...quote(1000) },
  { key: 'chain', name: 'بيزنس', tier: 1, mode: 'system', monthly_tickets: null, ...quote(5000) },
];

test('a new owner opens a shop in 3 steps and picks the plan by a question', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await context.grantPermissions(['geolocation'], { origin: 'http://localhost:3179' });
  await context.setGeolocation({ latitude: 30.05, longitude: 31.25 });
  let opened: Record<string, unknown> | undefined;
  let tier: { p_shop: string; p_plan: string } | undefined;
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'register_owner') { opened = route.request().postDataJSON(); return route.fulfill({ json: ID }); }
    if (name === 'shop_choose_tier') { tier = route.request().postDataJSON(); return route.fulfill({ json: null }); }
    const replies: Record<string, unknown> = {
      my_shops: [], my_has_gmail: true, my_sign_in_ways: { login: 'phone', phone: '01000000000' }, plans_public: PLANS,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');

  // step 1: the shop and the person
  await expect(page.getByText('خطوة 1 من 3: بيانات المحل')).toBeVisible();
  await page.getByLabel('اسم المحل').fill('صالون التجربة');
  await page.getByRole('button', { name: 'التالي', exact: true }).click();

  // step 2: the place; the shop opens here
  await expect(page.getByText('خطوة 2 من 3: مكان المحل')).toBeVisible();
  await page.getByRole('button', { name: 'افتح محلك', exact: true }).click();
  await expect(page.locator('.reg-shop .err')).toContainText('حدد مكان المحل');
  await page.getByRole('button', { name: 'استخدم مكاني' }).click();
  await expect(page.getByText('مكان المحل اتحدد')).toBeVisible();
  await page.getByRole('button', { name: 'افتح محلك', exact: true }).click();

  // step 3: the plan by a question
  await expect(page.getByText('خطوة 3 من 3: اختيار الباقة')).toBeVisible();
  expect(opened).toMatchObject({ p_shop_name: 'صالون التجربة', p_lat: 30.05, p_lng: 31.25 });
  await page.getByRole('radio', { name: /عايز سيستم حسابات لمحلي بس/ }).click();
  await expect(page.locator('.plan-fit')).toContainText('سيستم');
  await expect(page.locator('.plan-fit')).toContainText('مش ضمن الفترة المجانية');
  await expect(page.getByRole('button', { name: 'ابدأ بالباقة دي' })).toHaveCount(0);
  await page.getByRole('radio', { name: /عايز أدير محلي بالكامل/ }).click();
  await expect(page.locator('.plan-fit')).toContainText('الاحترافي');
  await page.getByRole('button', { name: 'ابدأ بالباقة دي' }).click();
  await expect.poll(() => tier).toEqual({ p_shop: ID, p_plan: 'pro' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
