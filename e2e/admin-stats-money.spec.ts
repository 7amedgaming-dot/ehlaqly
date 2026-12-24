import { expect, test } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { openFixture, useFixture } from './fixtures';

// A3.10 part 1: the admin home shows Ehlaqly's own money apart from shop sales, expected apart from collected,
// readable chart labels (no «Invalid Date») and no home-visit metric.
const perms = ['stats', 'shops.read', 'shops.edit', 'accounts.read', 'moderation', 'payments', 'books', 'plans.read', 'audit.read', 'platform', 'support.tickets', 'bookings.read'];

test('admin home splits platform money from shop sales and labels the chart', async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms, aal: 'aal2', mfa_enrolled: true, mfa_required: false, aal_ok: true, recent_mfa: true } });
    if (name === 'admin_stats') {
      const args = (route.request().postDataJSON() ?? {}) as { p_from?: string; p_to?: string };
      const from = args.p_from ?? '2026-12-01';
      const to = args.p_to ?? '2026-12-14';
      return route.fulfill({ json: {
        from, to, days: 14, bucket: 'day',
        shops: 60, shops_live: 50, shops_pending: 2, shops_trial: 30, shops_paying: 18, shops_new: 3,
        customers: 1200, customers_new: from === to ? 4 : 40, bookings: 300, accepted: 250, rejected: 20, finished: 220, no_shows: 9,
        home_requests: 7, revenue_month_egp: 9000, revenue_period_egp: 4321, payments_waiting: 2,
        platform_collected_egp: 4321, platform_expected_egp: 1500, platform_waiting_egp: 500, shop_sales_egp: 98765,
        previous: { bookings: 280, customers_new: 35, shops_new: 2, platform_collected_egp: 4000 },
        by_day: [{ day: '2026-12-12', bookings: 20, finished: 15 }, { day: '2026-12-13', bookings: 25, finished: 20 }, { day: '2026-12-14', bookings: 30, finished: 22 }],
        by_period: [],
        by_area: [{ area: 'المعادي', n: 12 }],
      } });
    }
    if (name === 'plans_public') return route.fulfill({ json: [{ key: 'system', name: 'سيستم فقط', tier: 2 }, { key: 'pro', name: 'الاحترافي', tier: 2 }] });
    if (name === 'admin_ops_summary') return route.fulfill({ json: {
      by_plan: [
        { plan: 'pro', name: 'الاحترافي', tier: 2, trial: 20, active: 10, grace: 2, ended: 1, total: 33 },
        { plan: 'none', name: 'none', tier: null, trial: 0, active: 0, grace: 0, ended: 4, total: 4 },
      ],
      tasks: { shops_pending: 2, shops_held: 1, payments_waiting: 3, support_open: 5, support_unanswered: 4, location_review: 0, shops_grace: 2 },
      health: { push_backlog: 0, push_failed_24h: 1, push_sent_24h: 120, checked_at: '2026-12-14T10:00:00Z' },
    } });
    if (name === 'admin_pending_payments') return route.fulfill({ json: [{ id: '00000000-0000-4000-8000-000000000001', shop_id: '00000000-0000-4000-8000-000000000002', shop: 'صالون المراجعة', owner_phone: null, plan: 'الأساسي', cycle: 'month', egp: 2900, method: 'instapay', payer: '01000000000', ref: null, submitted_at: '2026-12-14T10:00:00Z', has_receipt: false }] });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await context.addInitScript(() => {
    if (!localStorage.getItem('ehlaqly:prefs')) localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'light', style: 'pro', look: 2, lang: 'ar' }));
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await openFixture(page, '/admin#home');

  const money = page.getByRole('region', { name: 'الفلوس' });
  await expect(money).toBeVisible();
  await expect(money.getByText('فلوس احلقلي')).toBeVisible();
  await expect(money.getByText('جنيه فواتير لسه مدفوعتش')).toBeVisible();
  await expect(money.getByText('فلوس المحلات، مش دخل احلقلي')).toBeVisible();
  await expect(page.getByText('الحجوزات كل يوم')).toBeVisible();
  // R25.2: new shops by sign-up source; a long campaign name wraps, so the numbers stay on a 320 px screen.
  const sources = page.getByRole('region', { name: 'المحلات الجديدة جت منين' });
  await sources.locator('summary').click();
  await expect(sources.getByRole('listitem').filter({ hasText: 'facebook · cairo_dec' })).toContainText('٤ محل جديد · ٣ ظاهر للزباين · ٢ دافع');
  await expect(sources.getByRole('listitem').filter({ hasText: 'مش معروف' })).toContainText('٩ محل جديد');
  // V4 3.2: site visits by device and source.
  const visits = page.getByRole('region', { name: 'زيارات الموقع' });
  await visits.locator('summary').click();
  await expect(visits.locator('[data-visits="visitors"]')).toContainText('٢١٠');
  await expect(visits.locator('[data-visits="visits"]')).toContainText('٣٢٠');
  await expect(visits.locator('[data-visits="devices"]')).toContainText('أندرويد: ٢٠٠، آيفون: ٨٠، كمبيوتر: ٤٠');
  await expect(visits.locator('[data-visits="sources"]')).toContainText('فيسبوك: ١٨٠');
  await expect.poll(() => visits.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  // V4 3.1: installs we can count, and «غير متاح» for the ones we can't.
  const installs = page.getByRole('region', { name: 'تحميل التطبيق' });
  await installs.locator('summary').click();
  await expect(installs.locator('[data-install="play_open"]')).toContainText('٥٢');
  await expect(installs.locator('[data-install="play_open"]')).toContainText('أندرويد: ٤٠، كمبيوتر: ١٢');
  await expect(installs.locator('[data-install="apk_download"] .num')).toHaveText('٠');
  await expect(installs.locator('[data-install="play_installs"]')).toContainText('غير متاح');
  await expect.poll(() => installs.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  // V4 3.8: sign-in codes; phone and e-mail are added up apart.
  const codes = page.getByRole('region', { name: 'أكواد التحقق' });
  await codes.locator('summary').click();
  await expect(codes.getByText('١٥٠ اتطلب، ١٠٥ اتأكد (٧٠%)، ٣ ما اتبعتش')).toBeVisible();
  await expect(codes.getByText('١٠ اتطلب، ٨ اتأكد (٨٠%)، ١ ما اتبعتش')).toBeVisible();
  await expect(codes.getByText('نسيت كلمة السر (موبايل)')).toBeVisible();
  await expect(codes.getByText(/العد بدأ/)).toHaveCount(0);
  await expect.poll(() => codes.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect.poll(() => sources.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expect(page.getByText(/Invalid Date/)).toHaveCount(0);
  await expect(page.getByText(/الحلاقة في البيت/)).toHaveCount(0);
  // A3.10 part 2: urgent tasks link to their tab, plan states, push health.
  const tasks = page.getByRole('region', { name: 'قرارات النهارده' });
  await expect(tasks).toBeVisible();
  await expect(tasks.locator('[data-task="payments_waiting"]')).toContainText('٣');
  await expect(tasks.locator('[data-task="support_unanswered"]')).toHaveAttribute('href', '#help');
  const plans = page.getByRole('region', { name: 'المحلات حسب الباقة' });
  await expect(plans.locator('[data-plan="pro"]')).toContainText('الاحترافي');
  await expect(plans.locator('[data-plan="none"]')).toContainText('من غير باقة');
  // A plan on sale with no shop shows zeros; a plan with shops is not repeated.
  await expect(plans.locator('[data-plan="system"]')).toContainText('سيستم فقط');
  await expect(plans.locator('[data-plan="system"] .num')).toHaveText(['٠', '٠', '٠', '٠', '٠']);
  await expect(plans.locator('[data-plan="pro"]')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'صحة النظام' })).toContainText('١٢٠');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  // The cards that follow the period sit first and lead with the period's number; the others say they are «now».
  const customers = page.locator('[data-kpi="customers"]');
  await expect(customers.locator('b')).toHaveText('٤٠');
  await expect(customers).toContainText('الإجمالي ١٬٢٠٠');
  await page.getByRole('combobox', { name: 'الفترة' }).selectOption('yesterday');
  await expect(customers.locator('b')).toHaveText('٤');
  await expect(page.locator('[data-kpi="live"]')).toContainText('دلوقتي');
  // A3.11: hide, reorder, reload and reset overview cards without removing the finance section.
  await page.getByText('تخصيص الكروت', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'في الفترة المجانية', exact: true }).uncheck();
  await expect(page.locator('[data-kpi="trial"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'طلّع الحجوزات لفوق', exact: true }).click();
  await expect(page.locator('[data-admin-kpis] .kpi').first()).toHaveAttribute('data-kpi', 'bookings');
  await expect(money).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-admin-kpis] .kpi').first()).toHaveAttribute('data-kpi', 'bookings');
  await expect(page.locator('[data-kpi="trial"]')).toHaveCount(0);
  await page.getByText('تخصيص الكروت', { exact: true }).click();
  await page.getByRole('button', { name: 'رجّع الترتيب الأصلي', exact: true }).click();
  await expect(page.locator('[data-kpi="trial"]')).toBeVisible();
  await expect(page.locator('[data-admin-kpis] .kpi').first()).toHaveAttribute('data-kpi', 'customers');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expect(page.locator('[data-kpi="waiting-amount"]')).toContainText('٢٬٩٠٠');
  await page.locator('[data-kpi="waiting-amount"]').click();
  await expect(page).toHaveURL(/#payments\?view=waiting$/);
  await expect(page.getByText('صالون المراجعة', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'الفلوس وصلت · فعّل' })).toBeVisible();
  await page.reload();
  await expect(page.getByText('صالون المراجعة', { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.locator('[data-kpi="payments"]')).toBeVisible();
  await page.locator('[data-kpi="payments"]').click();
  await expect(page).toHaveURL(/#payments\?view=waiting$/);
  await page.getByRole('button', { name: 'لوحة المعلومات' }).click();
  await tasks.locator('[data-task="payments_waiting"]').click();
  await expect(page).toHaveURL(/#payments\?view=waiting$/);
});
