import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/** Ehlaqly 2.0 decision 79: a guest with an account signs in from a sheet over the shop page; the booking stays. */
for (const method of ['legacy-password', 'password'] as const) {
test(`signing in from the booking sheet with ${method} keeps the chosen services and the step`, async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  const signins: unknown[] = [];
  await useFixture(context, 'customer', (name, route) => {
    const replies: Record<string, unknown> = {
      shop_public: { id: ID, slug: 'fixture', name: 'صالون الاختبار', area: 'المعادي', lat: 30, lng: 31, photos: [],
        hours: '', offer: null, rating_avg: 0, rating_count: 0, is_open: true, bookable: true, chairs: [], queue_len: 0, free_chairs: 1,
        google_place_id: null, mode: 'system', services: [{ key: 'hair', name: 'قص شعر', price: 90, duration_min: 25 }] },
      shop_loyalty: null, shop_book_window: { ahead_days: 7 },
      shop_queue_state: { now_open: true, reason: null, wait_min: 0, limit: null },
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await context.addInitScript(() => { if (!sessionStorage.getItem('guest')) { localStorage.removeItem('ehlaqly-auth'); sessionStorage.setItem('guest', '1'); } });
  await page.route('**/api/signin', async (route) => {
    signins.push(route.request().postDataJSON());
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const enc = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
    await route.fulfill({ json: { access_token: `${enc({ alg: 'HS256' })}.${enc({ sub: ID, exp })}.fixture`, refresh_token: 'fixture' } });
  });
  const sends: unknown[] = [], verifies: unknown[] = [];
  await page.route('**/api/otp/send', async route => {
    if (route.request().method() === 'POST') sends.push(route.request().postDataJSON());
    await route.fulfill({ json: { otp: true, channel: 'beon' } });
  });
  await page.route('**/api/auth/unified-phone', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { enabled: true } });
    verifies.push(route.request().postDataJSON());
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const enc = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
    await route.fulfill({ json: { step: 'signed-in', role: 'customer', access_token: `${enc({ alg: 'HS256' })}.${enc({ sub: ID, exp })}.fixture`, refresh_token: 'fixture' } });
  });
  await openFixture(page, '/s/fixture');
  const hair = page.locator('.customer-services .svc').first();
  await hair.click();
  await page.getByRole('button', { name: 'التالي: الميعاد', exact: true }).click();
  await page.getByRole('button', { name: 'التالي: التأكيد', exact: true }).click();
  // V4 2.7: the rules are there before the booking is sent, the stop without opening anything
  await expect(page.getByText('بيتوقف حجزه من احلقلي 7 أيام', { exact: false })).toBeVisible();
  await page.getByText('قواعد الحجز', { exact: true }).click();
  await expect(page.getByText('خلال 14 يوم', { exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/rules-customer.png`, fullPage: true });
  await page.getByRole('button', { name: 'عندك حساب؟ ادخل' }).click();
  const sheet = page.getByRole('dialog', { name: 'ادخل بحسابك' });
  await expect(sheet).toBeVisible();
  if (method === 'legacy-password') {
    await sheet.getByRole('button', { name: 'الدخول بكلمة السر أو الإيميل', exact: true }).click();
    await sheet.getByLabel('رقم موبايلك').fill('01012345678');
    await sheet.getByLabel('كلمة السر').fill('secret-123');
    await sheet.getByRole('button', { name: 'ادخل', exact: true }).click();
    expect(signins).toEqual([{ phone: '+201012345678', password: 'secret-123' }]);
    expect(sends).toEqual([]);
  } else {
    await sheet.locator('#unified-phone').fill('01012345678');
    await sheet.getByRole('button', { name: 'متابعة', exact: true }).click();
    await sheet.locator('#unified-pass').fill('secret-123');
    await sheet.getByRole('button', { name: 'ادخل', exact: true }).click();
    await expect(sheet).toHaveCount(0);
    expect(sends).toEqual([]);
    expect(verifies).toEqual([]);
    expect(signins).toEqual([{ phone: '+201012345678', password: 'secret-123' }]);
  }
  await expect(sheet).toHaveCount(0);
  // still on the confirm step, same service, no guest form any more
  await expect(page.locator('.summary')).toContainText(/90|٩٠/);
  await expect(page.getByRole('button', { name: 'تأكيد الحجز', exact: true })).toBeVisible();
  await expect(page.getByLabel('اسمك')).toHaveCount(0);
});

}
