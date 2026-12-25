import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Admin 4.0, 4.6أ: only the goals that changed are sent, an empty box removes a goal, and a past month cannot be edited.
for (const width of [320, 1280]) test(`monthly goals: progress, edit, past month (${width}px)`, async ({ context, page }) => {
  const targets: Record<string, number | null> = { shops_new: 100, shops_paid: null, customers_new: 40, bookings: null, revenue: 20000, profit: null, expenses: 3000 };
  const actual: Record<string, number> = { shops_new: 60, shops_paid: 4, customers_new: 45, bookings: 310, revenue: 5000, profit: 1500, expenses: 3500 };
  const saved: unknown[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['stats', 'books', 'platform'], aal_ok: true } });
    if (name === 'admin_stats') { const { p_from: from, p_to: to } = route.request().postDataJSON(); return route.fulfill({ json: { from, to, days: 14, bucket: 'day', shops: 60, shops_live: 50, shops_pending: 0,
      shops_trial: 30, shops_paying: 18, shops_new: 3, customers: 1200, customers_new: 40, bookings: 300, accepted: 250, rejected: 20, finished: 220, no_shows: 9, revenue_month_egp: 9000, revenue_period_egp: 4321, payments_waiting: 0, previous: {}, by_day: [], by_period: [], by_area: [] } }); }
    if (name === 'admin_goals') {
      const past = route.request().postDataJSON()?.p_month;
      return route.fulfill({ json: { month: past ?? '2026-12-01', first: '2026-11-01', left: past ? 0 : 15, passed: past ? 1 : 0.5, can_edit: true,
        items: Object.keys(targets).map((key) => ({ key, actual: actual[key], target: targets[key] })) } });
    }
    if (name === 'admin_goals_save') { const g = route.request().postDataJSON().p_goals; saved.push(g); Object.assign(targets, g); return route.fulfill({ status: 204 }); }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width, height: 900 });
  await openFixture(page, '/admin#home');
  const box = page.locator('#admin-goals');
  await box.getByText('أهداف الشهر', { exact: true }).click();
  const shops = box.getByRole('group', { name: 'محلات جديدة' });
  await expect(shops).toContainText('٦٠ من ١٠٠ · ٦٠%');
  await expect(shops).toContainText('لو كملنا كده: حوالي ١٢٠');
  await expect(box.getByRole('group', { name: 'زباين جدد' })).toContainText('الهدف اتحقق');
  await expect(box.getByRole('group', { name: /^مصروفات/ })).toContainText('عدّى الحد بـ٥٠٠');
  await expect(box.getByRole('group', { name: /^مصروفات/ })).not.toContainText('لو كملنا كده');
  const colour = (name: string | RegExp) => box.getByRole('group', { name }).locator('[data-bar]').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await colour(/^مصروفات/)).not.toBe(await colour('محلات جديدة'));   // over the limit does not look like progress
  await expect(box.getByRole('group', { name: 'محلات دفعت اشتراك' })).toContainText('مفيش هدف');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.waitForTimeout(800).then(() => box.screenshot({ path: `${process.env.SHOTS}/goals-${width}.png` }));

  await box.getByRole('button', { name: 'عدّل الأهداف' }).click();
  await box.getByLabel('محلات دفعت اشتراك').fill('10');
  await box.getByLabel('إيراد محصّل (جنيه)').fill('');
  await box.getByRole('button', { name: 'احفظ', exact: true }).click();
  await expect(box).toContainText('اتحفظ.');
  expect(saved).toEqual([{ shops_paid: 10, revenue: null }]);
  await expect(box.getByRole('group', { name: 'محلات دفعت اشتراك' })).toContainText('٤ من ١٠');

  await box.getByRole('button', { name: 'الشهر اللي قبله' }).click();
  await expect(box).toContainText('شهر خلص');
  await expect(box.getByRole('button', { name: 'عدّل الأهداف' })).toHaveCount(0);
  await expect(box.getByRole('button', { name: 'الشهر اللي قبله' })).toHaveCount(0);
  await box.getByRole('button', { name: 'الشهر ده' }).click();
  await expect(box.getByRole('button', { name: 'عدّل الأهداف' })).toBeVisible();
});
