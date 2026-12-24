import { expect, test } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { openFixture, useFixture } from './fixtures';

// V4 3.9: the team chooses from which number each urgent task alerts.
test('urgent tasks alert from the saved number, and the platform team can change it', async ({ context, page }) => {
  let min: Record<string, number> = { shops_pending: 1, payments_waiting: 1, support_unanswered: 1, location_review: 0, shops_grace: 5, push_backlog: 1 };
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['stats', 'platform'], aal_ok: true } });
    if (name === 'admin_stats') return route.fulfill({ json: { from: route.request().postDataJSON().p_from, to: route.request().postDataJSON().p_to, days: 14, bucket: 'day',
      shops: 60, shops_live: 50, shops_pending: 0, shops_trial: 30, shops_paying: 18, shops_new: 3, customers: 1200, customers_new: 40,
      bookings: 300, accepted: 250, rejected: 20, finished: 220, no_shows: 9, revenue_month_egp: 9000, revenue_period_egp: 4321, payments_waiting: 3,
      previous: {}, by_day: [], by_period: [], by_area: [] } });
    if (name === 'admin_ops_summary') return route.fulfill({ json: { by_plan: [],
      tasks: { shops_pending: 0, shops_held: 0, payments_waiting: 3, support_open: 0, support_unanswered: 0, location_review: 40, shops_grace: 2 },
      health: { push_backlog: 0, push_failed_24h: 0, push_sent_24h: 9, checked_at: '2026-12-23T10:00:00Z' } } });
    if (name === 'admin_ops_alerts') return route.fulfill({ json: { min, can_edit: true } });
    if (name === 'admin_ops_alerts_save') { min = route.request().postDataJSON().p_min; return route.fulfill({ status: 204 }); }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await openFixture(page, '/admin#home');
  const tasks = page.getByRole('region', { name: 'قرارات النهارده' });
  await expect(tasks.locator('.kpi.warn')).toHaveCount(1);
  await expect(tasks.locator('.kpi').first()).toHaveAttribute('data-task', 'payments_waiting');
  await tasks.getByText('ظبّط التنبيهات', { exact: true }).click();
  const grace = tasks.getByLabel('محل في فترة السماح');
  await expect(grace).toHaveValue('5');
  await grace.fill('');
  await tasks.getByRole('button', { name: 'احفظ', exact: true }).click();
  await expect(tasks.getByRole('alert')).toContainText('من 0 لـ 999');
  await grace.fill('2');
  await tasks.getByLabel('دفعة مستنية تأكيد').fill('4');
  await tasks.getByRole('button', { name: 'احفظ', exact: true }).click();
  await expect(tasks.getByRole('status')).toContainText('اتحفظ.');
  await expect(tasks.locator('.kpi.warn')).toHaveCount(1);
  await expect(tasks.locator('.kpi.warn')).toHaveAttribute('data-task', 'shops_grace');
  expect(min).toMatchObject({ shops_grace: 2, payments_waiting: 4, location_review: 0 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
