import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/**
 * Ehlaqly 2.0: opening a shop in 3 steps (the shop, the place, the plan by a question). Prices come only from
 * plans_public; System has 7 free days and no first-month discount. Every request goes to the local fixture.
 */
const quote = (egp: number, intro: number | null = null) => ({ trial: { days: 7 }, month: { egp, egp_full: egp, discount_pct: 0, intro_egp: intro, intro_pct: intro ? 50 : 0 },
  year: { egp: egp * 10, egp_full: egp * 10, discount_pct: 0 } });
const PLANS = [
  { key: 'system', name: 'سيستم', tier: 3, mode: 'system', monthly_tickets: null, public_offer: false, ...quote(150) },
  { key: 'start', name: 'الأساسي', tier: 3, mode: 'simple', monthly_tickets: 500, ...quote(500, 250) },
  { key: 'pro', name: 'الاحترافي', tier: 2, mode: 'system', monthly_tickets: 2000, ...quote(1000, 500) },
  { key: 'chain', name: 'بيزنس', tier: 1, mode: 'system', monthly_tickets: null, ...quote(5000, 2500) },
];

test('a new owner opens a shop in 3 steps and picks the plan by a question', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await context.grantPermissions(['geolocation'], { origin: 'http://localhost:3179' });
  await context.setGeolocation({ latitude: 30.05, longitude: 31.25 });
  let opened: Record<string, unknown> | undefined;
  let tier: { p_shop: string; p_plan: string } | undefined;
  await useFixture(context, 'barber', (name, route) => {
    // Location 2.0: the shop and its place in one call
    if (name === 'register_shop') { opened = route.request().postDataJSON(); return route.fulfill({ json: { shop: ID, status: 'ok' } }); }
    if (name === 'shop_choose_tier') { tier = route.request().postDataJSON(); return route.fulfill({ json: null }); }
    const replies: Record<string, unknown> = {
      my_shops: [], my_has_gmail: true, my_sign_in_ways: { login: 'phone', phone: '01000000000' }, plans_public: PLANS,
      eg_governorates: [{ code: 'cairo', name: 'القاهرة', name_en: 'Cairo', lat: 30.0444, lng: 31.2357 }],
      eg_cities: [{ id: 4, governorate: 'cairo', name: 'وسط البلد', lat: 30.0478, lng: 31.24 }],
      place_issue: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');

  // step 1: the shop and the person
  await expect(page.getByText(/خطوة (1|.) من (3|٣): بيانات المحل/)).toBeVisible();
  await page.getByLabel('اسم المحل').fill('صالون التجربة');
  await page.getByRole('button', { name: 'التالي', exact: true }).click();

  // step 2: the place; the shop opens here
  await expect(page.getByText(/خطوة (2|.) من (3|٣): مكان المحل/)).toBeVisible();
  // #304: governorate, city, full address and the pin, with the warning; nothing to save until all are there
  const open = page.getByRole('button', { name: 'افتح محلك', exact: true });
  await expect(open).toBeDisabled();
  await expect(page.getByText('حط الـ pin على باب المحل بالظبط.')).toBeVisible();
  await page.getByRole('combobox').nth(0).selectOption('cairo');
  await page.getByRole('combobox').nth(1).selectOption('4');
  await page.getByLabel('العنوان بالتفصيل').fill('شارع الجيش، جنب الصيدلية');
  await expect(open).toBeDisabled();
  await page.getByRole('button', { name: 'أنا في المحل دلوقتي' }).click();
  const permission = page.getByRole('dialog', { name: 'حدّد مكان المحل 📍' });
  await expect(permission).toBeVisible();
  await expect(permission).not.toContainText('الزباين');
  await permission.getByRole('button', { name: 'تحديد موقع المحل' }).click();
  await expect(page.getByText(/اتحدد مكانك/)).toBeVisible();
  await open.click();

  // step 3: the plan by a question
  await expect(page.getByText(/خطوة (3|.) من (3|٣): اختيار الباقة/)).toBeVisible();
  expect(opened).toMatchObject({ p_shop_name: 'صالون التجربة', p_city: 4, p_address: 'شارع الجيش، جنب الصيدلية', p_lat: 30.05, p_lng: 31.25,
    p_source: 'gps', p_confirm_far: false });
  await page.getByRole('radio', { name: /عايز سيستم حسابات لمحلي بس/ }).click();
  await expect(page.locator('.plan-fit')).toContainText('سيستم');
  await expect(page.getByText('جرّب إحلقلي ٧ أيام مجانًا، ووفّر ٥٠% على أول شهر اشتراك!')).toBeVisible();
  await expect(page.locator('.plan-fit')).toContainText('٧ أيام ببلاش');
  await expect(page.locator('.plan-fit')).not.toContainText('أول شهر مدفوع');
  await expect(page.getByRole('button', { name: 'ابدأ بالباقة دي' })).toBeVisible();
  await page.getByRole('radio', { name: /عايز أدير محلي بالكامل/ }).click();
  await expect(page.locator('.plan-fit')).toContainText('الاحترافي');
  await page.getByRole('button', { name: 'ابدأ بالباقة دي' }).click();
  await expect.poll(() => tier).toEqual({ p_shop: ID, p_plan: 'pro' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
