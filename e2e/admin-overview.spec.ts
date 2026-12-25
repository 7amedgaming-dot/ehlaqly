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
    const live = page.getByRole('region', { name: lang === 'ar' ? 'فاتح دلوقتي' : 'Open now' });
    await expect(live.locator('[data-live="customers"] b')).toHaveText(num(12));
    await expect(live.locator('[data-live="visitors"] b')).toHaveText(num(0));
    await expect(live.locator('[data-live="hour"]')).toContainText(num(6));
    const decisions = page.getByRole('region', { name: lang === 'ar' ? 'قرارات النهارده' : "Today's decisions" });
    await expect(decisions).toContainText(lang === 'ar' ? 'مفيش حاجة وصلت لحد التنبيه' : 'Nothing has reached its alert level');
    expect((await decisions.boundingBox())!.y).toBeLessThan((await box.boundingBox())!.y);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    expect(asked.filter((x) => x === 'whoami').length).toBe(1);   // the page already knows who is signed in
    expect(asked.filter((x) => x === 'admin_activity').length).toBeLessThanOrEqual(2);   // shared with the section below (2: strict re-run)
    await box.locator('[data-overview="visitors"]').click();
    await expect(page.locator('#admin-visits')).toBeInViewport();
    await expect(page.locator('#admin-visits [data-visits="visitors"]')).toBeVisible();   // the card opens its closed report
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

// 4.1ب: the card order belongs to the account, so it follows the admin to another device.
test('admin card order is saved to the account, and a failed save says so', async ({ context, page }) => {
  let saved: { order: string[]; hidden: string[] } | null = { order: ['live'], hidden: ['trial'] };
  let broken = false;
  await useFixture(context, 'admin', (name, route) => {
    const args = route.request().postDataJSON() ?? {};
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['stats'], aal_ok: true } });
    if (name === 'admin_stats') return route.fulfill({ json: stats(args.p_from, args.p_to) });
    if (name === 'admin_ops_summary') return route.fulfill({ json: quiet });
    if (name === 'admin_kpi_layout') return route.fulfill({ json: saved });
    if (name === 'admin_kpi_layout_save') {
      if (broken) return route.fulfill({ status: 500, json: { message: 'x' } });
      saved = args.p_layout; return route.fulfill({ status: 204 });
    }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await openFixture(page, '/admin#home');
  const first = page.locator('[data-admin-kpis] .kpi').first();
  await expect(first).toHaveAttribute('data-kpi', 'live');   // nothing on this device: it came from the account
  await expect(page.locator('[data-kpi="trial"]')).toHaveCount(0);
  await expect(page.locator('[data-read-at]')).toContainText('آخر تحديث');
  await page.getByText('الأرقام دي بتحسب إيه؟', { exact: true }).click();
  await expect(page.getByText('حسابات زباين اتعملت في الفترة.')).toBeVisible();
  await expect(page.getByText('جنيه مصروف إعلانات')).toHaveCount(0);   // no books permission
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByText('تخصيص الكروت', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'في الفترة المجانية', exact: true }).check();
  await page.getByRole('checkbox', { name: 'محل دافع', exact: true }).uncheck();
  await expect.poll(() => saved!.hidden).toEqual(['paying']);
  await page.evaluate(() => localStorage.removeItem('ehlaqly:admin-kpi-layout'));   // another device
  await page.reload();
  await expect(first).toHaveAttribute('data-kpi', 'live');
  await expect(page.locator('[data-kpi="paying"]')).toHaveCount(0);
  broken = true;
  await page.getByText('تخصيص الكروت', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'محل دافع', exact: true }).check();
  await expect(page.getByRole('alert').filter({ hasText: 'ما اتحفظش على حسابك' })).toBeVisible();
  await expect(page.locator('[data-kpi="paying"]')).toBeVisible();
});

// 4.2أ: a counter that can't be read is «غير متاح», never 0 people.
test('admin open now says when it is not available', async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => {
    const args = route.request().postDataJSON() ?? {};
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['stats'], aal_ok: true } });
    if (name === 'admin_stats') return route.fulfill({ json: stats(args.p_from, args.p_to) });
    if (name === 'admin_ops_summary') return route.fulfill({ json: quiet });
    if (name === 'admin_live_now') return route.fulfill({ status: 500, json: { message: 'x' } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin#home');
  const live = page.getByRole('region', { name: 'فاتح دلوقتي' });
  for (const k of ['customers', 'barbers', 'visitors']) await expect(live.locator(`[data-live="${k}"] b`)).toHaveText('غير متاح');
  await expect(live.locator('[data-live="hour"]')).toHaveCount(0);
});

// 4.1ج: reports open on demand; a closed one asks for nothing, and the choice (and the small sidebar) stays on the device.
test('admin home reports open on demand and stay as they were left', async ({ context, page }) => {
  const asked: string[] = [];
  let broken = false;
  await useFixture(context, 'admin', (name, route) => {
    asked.push(name);
    const args = route.request().postDataJSON() ?? {};
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['stats'], aal_ok: true } });
    if (name === 'admin_stats') return route.fulfill({ json: stats(args.p_from, args.p_to) });
    if (name === 'admin_ops_summary') return route.fulfill({ json: quiet });
    if (name === 'admin_signup_sources') return route.fulfill({ json: [] });
    if (name === 'admin_otp_usage' && broken) return route.fulfill({ status: 500, json: { message: 'x' } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await openFixture(page, '/admin#home');
  const codes = page.getByRole('region', { name: 'أكواد التحقق' }), signups = page.getByRole('region', { name: 'المحلات الجديدة جت منين' });
  await expect(codes).toBeVisible();
  for (const id of ['activity', 'signups', 'visits', 'installs', 'codes']) await expect(page.locator(`#admin-${id} details`)).not.toHaveAttribute('open');
  expect(asked).not.toContain('admin_otp_usage');
  expect(asked).not.toContain('admin_signup_sources');
  await codes.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(codes).toContainText('أكواد الموبايل');
  await signups.locator('summary').click();
  await expect(signups).toContainText('مفيش محلات جديدة في الفترة دي.');
  await signups.locator('summary').click();
  const nav = page.getByRole('navigation', { name: 'أقسام الإدارة' });
  const wide = (await nav.boundingBox())!.width;
  await nav.getByRole('button', { name: 'صغّر القايمة' }).click();
  await expect.poll(async () => (await nav.boundingBox())!.width).toBeLessThan(wide / 2);
  broken = true;
  await page.reload();
  await expect(codes).toContainText('الأرقام مش متاحة دلوقتي.');
  await expect(page.locator('#admin-signups details')).not.toHaveAttribute('open');
  await expect(nav.getByRole('button', { name: 'كبّر القايمة' })).toHaveAttribute('aria-pressed', 'true');
});
