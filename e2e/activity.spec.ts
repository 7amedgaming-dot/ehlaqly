import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Booking Rules V4 3.3 and 3.4: a day of use is recorded once, and what is not known yet is not shown as 0.
test('opening the app records the day once, however much it is used', async ({ context, page }) => {
  let pings = 0;
  await useFixture(context, 'customer', (name, route) => { if (name === 'activity_ping') { pings++; return route.fulfill({ status: 204 }); } });
  await openFixture(page, '/bookings');
  await expect.poll(() => pings).toBe(1);
  for (let i = 0; i < 3; i++) await page.mouse.click(5, 300 + i);
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('online')); });
  await page.waitForTimeout(500);
  expect(pings).toBe(1);
});

test('a failed record is not retried on every tap', async ({ context, page }) => {
  let pings = 0;
  await useFixture(context, 'customer', (name, route) => { if (name === 'activity_ping') { pings++; return route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'missing' } }); } });
  await openFixture(page, '/bookings');
  await expect.poll(() => pings).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  const first = pings;
  for (let i = 0; i < 3; i++) await page.mouse.click(5, 300 + i);
  await page.waitForTimeout(300);
  expect(pings).toBe(first);
});

test('the admin reads activity with unknown numbers named', async ({ context, page }) => {
  const asked: Record<string, unknown>[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'admin_activity') asked.push(route.request().postDataJSON());
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['stats'], aal_ok: true } });
    if (name === 'admin_stats') { // the numbers show only for the period that was asked for
      const { p_from, p_to } = route.request().postDataJSON();
      return route.fulfill({ json: { previous: {}, by_day: [], by_area: [], days: 14, shops: 60, shops_live: 52, shops_pending: 0, shops_trial: 0, shops_paying: 0, shops_new: 0,
        customers: 1200, customers_new: 0, bookings: 0, accepted: 0, rejected: 0, finished: 0, no_shows: 0, revenue_month_egp: 0, revenue_period_egp: 0, payments_waiting: 0, from: p_from, to: p_to } });
    }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin');
  const card = page.getByRole('region', { name: 'النشاط والرجوع' });
  await card.locator('summary').click();
  await expect(card.getByText('١٬٢٥٠')).toBeVisible();
  await expect(card.getByRole('listitem').filter({ hasText: 'من 14 يوم' })).toContainText('غير متاح');
  await expect(card.getByRole('listitem').filter({ hasText: 'بعد ٧ يوم' })).toContainText('غير متاح');
  await expect(card.getByRole('listitem').filter({ hasText: 'طلبوا حجز' })).toContainText('١٨ من ٤٠ (٤٥%)');
  await expect(card.getByRole('listitem').filter({ hasText: 'جالها أول طلب حجز' })).toContainText('٢٦ من ١٣٠ (٢٠%)');
  await expect(card.getByRole('listitem').filter({ hasText: 'بدأت خلال' })).toContainText('١٫٥');
  expect(asked[0].p_from).toBeTruthy();
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    const cut = await card.evaluate((el) => { const box = el.getBoundingClientRect();
      return [...el.querySelectorAll('.kpi, li, li > *')].filter((x) => { const r = x.getBoundingClientRect(); return r.left < box.left - 1 || r.right > box.right + 1; }).map((x) => x.textContent); });
    expect(cut).toEqual([]);
    if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/activity-${width}.png` });
  }
});
