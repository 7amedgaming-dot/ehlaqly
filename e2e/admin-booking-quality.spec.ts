import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Booking Rules V4 stage 2: every percentage says what it is out of, and a number opens the bookings behind it.
test('the booking report explains its numbers and opens the matching bookings', async ({ context, page }) => {
  const asked: Record<string, unknown>[] = []; const reports: Record<string, unknown>[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['bookings.read'], aal_ok: true } });
    if (name === 'admin_bookings') asked.push(route.request().postDataJSON());
    if (name === 'admin_booking_quality') reports.push(route.request().postDataJSON());
    if (name === 'admin_booking_detail') return route.fulfill({ json: { id: 'b1', shop_id: 's1', shop: 'صالون', source: 'app', status: 'no_show', customer: 'عمر', phone_last4: '1111',
      people: [], timeline: [], admin_actions: [], reason: null, scheduled_at: null, duration_min: 20, price: 80,
      changes: [{ id: 1, status: 'requested', actor: 'customer', at: '2026-12-10T10:00:00Z', early: null, arrived: null },
        { id: 2, status: 'no_show', actor: 'shop', at: '2026-12-10T10:05:00Z', early: true, arrived: true }] } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin#bookings');
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const report = page.getByRole('region', { name: 'أداء الحجوزات' });
    await expect(report.getByRole('button', { name: /المحل ما ردّش عليها/ })).toContainText('٢٠ من ١٨٥');
    if (width === 320) for (const summary of await report.locator('summary').all()) await summary.click();
    await expect(report.getByText('١ موقوفين وهما غابوا أقل من 3 حجوزات (حجز مجموعة).')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    // A card clips what overflows it, so the page width alone would not show a cut number.
    const cut = await report.evaluate((el) => { const box = el.getBoundingClientRect();
      return [...el.querySelectorAll('.kpi, .chip, .note, summary, p, select')].filter((x) => { const r = x.getBoundingClientRect();
        return !x.closest('.table-wrap') && (r.left < box.left - 1 || r.right > box.right + 1); }).map((x) => x.textContent); });
    expect(cut).toEqual([]);
    if (process.env.SHOTS) await report.screenshot({ path: `${process.env.SHOTS}/quality-${width}.png` });
  }
  const report = page.getByRole('region', { name: 'أداء الحجوزات' });
  asked.length = 0;
  await report.getByRole('button', { name: /المحل ما ردّش عليها/ }).click();
  await expect.poll(() => asked.at(-1)).toMatchObject({ p_status: 'expired', p_source: 'app', p_from: reports.at(-1)!.p_from, p_to: reports.at(-1)!.p_to });
  await expect(page.getByLabel('حالة الحجز')).toHaveValue('expired');

  // The log cannot filter by governorate, so a filtered number is not a link.
  await report.getByLabel('المحافظة').selectOption('giza');
  await expect.poll(() => reports.at(-1)).toMatchObject({ p_governorate: 'giza', p_plan: null });
  await expect(report.getByRole('button', { name: /المحل ما ردّش عليها/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'التفاصيل' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'تفاصيل الحجز' });
  await expect(drawer.getByText('اتسجّل قبل الميعاد وفترة السماح.')).toBeVisible();
  await expect(drawer.getByText('الزبون كان مسجّل إنه وصل.')).toBeVisible();
});
