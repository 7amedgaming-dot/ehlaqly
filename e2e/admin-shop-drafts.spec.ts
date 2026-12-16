import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';

// A3.5 (owner 2026-12-15): the admin adds a shop in the barber's name; the barber links it after proving his phone.
const GOVS = [{ code: 'cairo', name: 'القاهرة', name_en: 'Cairo', lat: 30.0444, lng: 31.2357 }];
const CITIES = [{ id: 4, governorate: 'cairo', name: 'وسط البلد', lat: 30.0478, lng: 31.24 }];

test('the admin saves a shop for a barber by phone, sees it waiting and can cancel it', async ({ context, page }) => {
  let sent: Record<string, unknown> | undefined;
  const drafts: Record<string, unknown>[] = [];
  let cancelled: unknown;
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['shops.read', 'shops.edit', 'plans.edit'], aal_ok: true } });
    if (name === 'eg_governorates') return route.fulfill({ json: GOVS });
    if (name === 'eg_cities') return route.fulfill({ json: CITIES });
    if (name === 'admin_plans') return route.fulfill({ json: [{ key: 'start', name: 'الأساسي' }, { key: 'pro', name: 'الاحترافي' }] });
    if (name === 'admin_shop_drafts') return route.fulfill({ json: drafts });
    if (name === 'admin_shop_draft_create') {
      sent = route.request().postDataJSON();
      drafts.push({ id: 'd1', owner_name: sent!.p_owner_name, owner_phone: '+201035511111', shop_name: sent!.p_shop_name, area: sent!.p_area,
        plan: sent!.p_plan, note: '', created_at: '2026-12-15T10:00:00Z', by: 'الأدمن', state: 'open', claimed_shop_id: null });
      return route.fulfill({ json: 'd1' });
    }
    if (name === 'admin_shop_draft_cancel') { cancelled = route.request().postDataJSON(); drafts[0].state = 'cancelled'; return route.fulfill({ json: null }); }
  });
  await page.setViewportSize({ width: 375, height: 900 });
  await openFixture(page, '/admin#shops');
  const box = page.getByRole('region', { name: 'محلات مستنية أصحابها' });
  await expect(box).toContainText('مفيش محلات مستنية.');
  await box.getByRole('button', { name: 'ضيف محل لحلاق' }).click();
  await box.getByLabel('اسم الحلاق').fill('عم سيد');
  await box.getByLabel('موبايل الحلاق').fill('٠١٠٣٥٥١١١١١');
  await box.getByLabel('اسم المحل').fill('صالون سيد');
  await box.getByLabel('عنوان المحل').fill('شارع شبرا قدام المحطة');
  await box.getByLabel('المحافظة').selectOption('cairo');
  await box.getByLabel('المدينة').selectOption('4');
  await box.getByLabel('المكان: لينك جوجل ماب أو الإحداثيات').fill('https://www.google.com/maps/place/x/@30.0712,31.2451,17z');
  await box.getByLabel('الباقة').selectOption('pro');
  await box.getByRole('button', { name: 'سجّل المحل' }).click();
  await expect(box.getByRole('status')).toContainText('صالون سيد');
  expect(sent).toMatchObject({ p_owner_name: 'عم سيد', p_owner_phone: '01035511111', p_shop_name: 'صالون سيد', p_city: 4,
    p_area: 'شارع شبرا قدام المحطة', p_plan: 'pro' });
  // The map may move the pin once it loads; the link's place is what was typed.
  expect(Math.abs(Number(sent!.p_lat) - 30.0712)).toBeLessThan(0.01);
  await expect(box.locator('[data-draft="open"]')).toContainText('مستني الحلاق');
  await box.getByRole('button', { name: 'الغيه' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'الغيه' }).click();
  await expect.poll(() => cancelled).toEqual({ p_draft: 'd1' });
  await expect(box.locator('[data-draft="cancelled"]')).toContainText('اتلغى');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('a barber with no shop sees the shop saved in his name and links it', async ({ context, page }) => {
  let claimed: unknown;
  const shops: unknown[] = [];
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'my_shop_drafts') return route.fulfill({ json: claimed ? [] : [{ id: 'd1', shop_name: 'صالون سيد', area: 'شارع شبرا', owner_name: 'عم سيد' }] });
    if (name === 'claim_shop_draft') { claimed = route.request().postDataJSON(); return route.fulfill({ json: 'shop-1' }); }
    const replies: Record<string, unknown> = { my_shops: shops, my_has_gmail: true, my_sign_in_ways: { login: 'phone', phone: '01035511111' } };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await page.setViewportSize({ width: 360, height: 850 });
  await openFixture(page, '/barber');
  const card = page.getByRole('region', { name: 'محل مستنيك' });
  await expect(card).toContainText('صالون سيد');
  await card.getByRole('button', { name: 'ده محلي' }).click();
  await expect.poll(() => claimed).toEqual({ p_draft: 'd1' });
  await expect(card).toHaveCount(0);
});
