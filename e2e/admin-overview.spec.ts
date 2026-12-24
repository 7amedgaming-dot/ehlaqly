import { expect, test } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { openFixture, useFixture } from './fixtures';

// Admin 4.0 (4.1أ): today's decisions come first, then the short answers; what can't be read is «غير متاح», never 0.
const stats = (from: string, to: string) => ({ from, to, days: 14, bucket: 'day', shops: 60, shops_live: 50, shops_pending: 0, shops_trial: 30, shops_paying: 18, shops_new: 3,
  customers: 1200, customers_new: 40, bookings: 300, accepted: 250, rejected: 20, finished: 220, no_shows: 9, revenue_month_egp: 9000, revenue_period_egp: 4321, payments_waiting: 0,
  previous: {}, by_day: [], by_period: [], by_area: [] });
const quiet = { by_plan: [], tasks: { shops_pending: 0, shops_held: 0, payments_waiting: 0, support_open: 0, support_unanswered: 0, location_review: 0, shops_grace: 0 },
  health: { push_backlog: 0, push_failed_24h: 0, push_sent_24h: 9, checked_at: '2026-12-23T10:00:00Z' } };
const total = { id: null, name: null, total: true, leads: 5, contacted: 4, interested: 2, joined: 1, joined_paid: 0, join_days: null, registered: 14, live: 9, working: 6, paid: 3, pay_days: null, late: 2 };

for (const lang of ['ar', 'en'] as const) for (const width of [320, 1280]) {
  test(`admin overview answers first (${lang}, ${width}px)`, async ({ context, page }) => {
    const asked: string[] = [];
    await useFixture(context, 'admin', (name, route) => {
      asked.push(name);
      const args = route.request().postDataJSON() ?? {};
      if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['stats', 'books', 'shops.edit', 'shops.read'], aal_ok: true } });
      if (name === 'admin_stats') return route.fulfill({ json: stats(args.p_from, args.p_to) });
      if (name === 'admin_ops_summary') return route.fulfill({ json: quiet });
      if (name === 'admin_sales_stats') return route.fulfill({ json: [total] });
      if (name === 'admin_books') return route.fulfill({ json: { ...(adminReplies.admin_books as object), revenue_egp: 9000, expenses: 9500, profit_egp: -500,
        expenses_by_category: [{ category: 'ads', amount: 2500 }, { category: 'hosting', amount: 7000 }] } });
      if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
    });
    await context.addInitScript((l) => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: l === 'ar' ? 'light' : 'dark', style: 'glass', look: 2, lang: l })), lang);
    await page.setViewportSize({ width, height: 900 });
    await openFixture(page, '/admin#home');
    const num = (x: number) => x.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');
    const box = page.getByRole('region', { name: lang === 'ar' ? 'نظرة سريعة' : 'At a glance' });
    const value = (key: string) => box.locator(`[data-overview="${key}"] b`);
    await expect(value('opened')).toHaveText(num(18));
    await expect(value('open_shops')).toHaveText(num(31));
    await expect(value('visitors')).toHaveText(num(210));
    await expect(value('downloads')).toHaveText(num(52));   // the 7 browser installs are not download taps
    await expect(value('profit')).toHaveText(num(-500));
    await expect(value('ads')).toHaveText(num(2500));
    await expect(value('sales')).toHaveText(num(14));
    const decisions = page.getByRole('region', { name: lang === 'ar' ? 'قرارات النهارده' : "Today's decisions" });
    await expect(decisions).toContainText(lang === 'ar' ? 'مفيش حاجة وصلت لحد التنبيه' : 'Nothing has reached its alert level');
    expect((await decisions.boundingBox())!.y).toBeLessThan((await box.boundingBox())!.y);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    expect(asked.filter((x) => x === 'admin_activity').length).toBeLessThanOrEqual(2);   // shared with the section below (2: strict re-run)
    await box.locator('[data-overview="visitors"]').click();
    await expect(page.locator('#admin-visits')).toBeInViewport();
    await box.locator('[data-overview="sales"]').click();
    await expect(page).toHaveURL(/#crm\?view=sales$/);
  });
}

test('admin overview says unavailable, and never asks for money it may not see', async ({ context, page }) => {
  const asked: string[] = [];
  await useFixture(context, 'admin', (name, route) => {
    asked.push(name);
    const args = route.request().postDataJSON() ?? {};
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['stats'], aal_ok: true } });
    if (name === 'admin_stats') return route.fulfill({ json: stats(args.p_from, args.p_to) });
    if (['admin_activity', 'admin_site_visits', 'admin_ops_summary'].includes(name)) return route.fulfill({ status: 500, json: { message: 'x' } });
    if (name === 'admin_install_counts') return route.fulfill({ json: { since: null, rows: [] } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin#home');
  const box = page.getByRole('region', { name: 'نظرة سريعة' });
  for (const key of ['opened', 'open_shops', 'visitors', 'downloads']) await expect(box.locator(`[data-overview="${key}"] b`)).toHaveText('غير متاح');
  await expect(box.locator('[data-overview]')).toHaveCount(4);
  await expect(page.getByRole('region', { name: 'قرارات النهارده' })).toContainText('الأرقام مش متاحة دلوقتي.');
  await expect(page.locator('[data-kpi="customers"]')).toBeVisible();
  expect(asked).not.toContain('admin_books');
  expect(asked).not.toContain('admin_sales_stats');
});
