import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Admin 2.0 §16: a month of bookings; a day opens its bookings in the log with the other filters cleared.
test('bookings calendar: month, day to log, months before and a failed month', async ({ context, page }) => {
  await page.clock.setFixedTime(new Date('2026-11-30T22:30:00Z')); // already 1 December in Cairo
  const reports: { p_from: string; p_to: string }[] = [];
  const logs: Record<string, unknown>[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['bookings.read'], aal_ok: true } });
    if (name === 'admin_booking_report') {
      const args = route.request().postDataJSON(); reports.push(args);
      if (args.p_from === '2026-10-01') return route.fulfill({ status: 400, json: { code: 'P0001', message: 'المدة مش مظبوطة.' } });
      const by_day = args.p_from === '2026-11-01' ? [{ day: '2026-11-07', n: 1234, done: 1000 }] : [{ day: '2026-12-01', n: 5, done: 3 }];
      return route.fulfill({ json: { ...(adminReplies.admin_booking_report as object), by_day } });
    }
    if (name === 'admin_bookings') { logs.push(route.request().postDataJSON()); return route.fulfill({ json: adminReplies.admin_bookings }); }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await openFixture(page, '/admin#bookings');
  const cal = page.getByRole('region', { name: 'تقويم الحجوزات' });
  await expect(cal.getByRole('button', { name: '١ ديسمبر: ٥ حجز، خلص منهم ٣' })).toBeEnabled();
  expect(reports).toContainEqual({ p_from: '2026-12-01', p_to: '2026-12-31' });
  await expect(cal.getByRole('button', { name: 'الشهر اللي بعده' })).toBeDisabled();
  await expect(cal.getByRole('button', { name: '٢ ديسمبر', exact: true })).toBeDisabled();

  await cal.getByRole('button', { name: 'الشهر اللي قبله' }).click();
  const day = cal.getByRole('button', { name: /^٧ نوفمبر: / });
  await expect(day).toBeEnabled();
  expect(reports).toContainEqual({ p_from: '2026-11-01', p_to: '2026-11-30' });
  // 1 November 2026 is a Sunday: second column, right after Saturday the 7th's column.
  const box = async (name: RegExp) => (await cal.getByRole('button', { name }).boundingBox())!;
  expect((await box(/^٧ نوفمبر/)).x).toBeGreaterThan((await box(/^١ نوفمبر/)).x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);

  // A four-digit number stays inside its cell on a 320 px screen.
  expect(await day.evaluate((el) => { const cell = el.getBoundingClientRect(), num = el.querySelector('b')!.getBoundingClientRect(); return num.left >= cell.left && num.right <= cell.right; })).toBe(true);

  // Filters left in the form must not hide bookings of the opened day.
  await page.getByRole('textbox', { name: 'اسم المحل' }).fill('النيل');
  await day.click();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => logs.at(-1)).toMatchObject({ p_from: '2026-11-07', p_to: '2026-11-07', p_shop: null, p_status: null, p_source: null, p_late: false });
  await expect(page.getByRole('textbox', { name: 'اسم المحل' })).toHaveValue('');
  await expect(page.getByRole('heading', { name: 'سجل الحجوزات' })).toBeInViewport();

  await cal.getByRole('button', { name: 'الشهر اللي قبله' }).click();
  await expect(cal.getByRole('alert')).toHaveText('المدة مش مظبوطة.');
  await cal.getByRole('button', { name: 'الشهر اللي بعده' }).click();
  await expect(day).toBeEnabled();
});
