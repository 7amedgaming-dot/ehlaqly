import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Admin 4.0, 4.8أ: the fact, its days and a suggestion; someone owns an alert or closes it, and it says when it can't be read.
const stats = (from: string, to: string) => ({ from, to, days: 14, bucket: 'day', shops: 60, shops_live: 50, shops_pending: 0, shops_trial: 30, shops_paying: 18, shops_new: 3, customers: 1200, customers_new: 40,
  bookings: 300, accepted: 250, rejected: 20, finished: 220, no_shows: 9, revenue_month_egp: 9000, revenue_period_egp: 4321, payments_waiting: 0, previous: {}, by_day: [], by_period: [], by_area: [] });
const base = { base: null, detail: null, assignee: null as string | null, assignee_name: null as string | null, note: '', closed: false, closed_until: null as string | null };
const ME = '00000000-0000-0000-0000-0000000000c1';

for (const [width, lang] of [[320, 'ar'], [1280, 'ar'], [320, 'en']] as const) test(`alerts centre (${lang}, ${width}px)`, async ({ context, page }) => {
  const items = [{ ...base, key: 'codes_failed', level: 3, value: 40, base: 100 }, { ...base, key: 'goals_behind', level: 2, value: 2, detail: ['shops_new', 'bookings'] },
    { ...base, key: 'complaints_repeat', level: 2, value: 6, detail: ['booking'] }, { ...base, key: 'areas_empty', level: 1, value: 7, detail: ['المعادي', 'الشيخ زايد', 'أكتوبر', 'مدينة نصر', 'حلوان', 'شبرا', 'الهرم'] }];
  const saved: unknown[] = [];
  await useFixture(context, 'admin', (name, route) => {
    const args = route.request().postDataJSON() ?? {};
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['stats', 'shops.read'], aal_ok: true } });
    if (name === 'admin_stats') return route.fulfill({ json: stats(args.p_from, args.p_to) });
    if (name === 'admin_crm_staff') return route.fulfill({ json: [{ id: ME, name: 'سارة' }] });
    if (name === 'admin_alerts') return route.fulfill({ json: { checked_at: '2026-12-25T10:00:00Z', items } });
    if (name === 'admin_alert_save') {
      saved.push(args);
      Object.assign(items.find((x) => x.key === args.p_key)!, { assignee: args.p_assignee, assignee_name: args.p_assignee ? 'سارة' : null, note: args.p_note, closed: args.p_closed, closed_until: args.p_closed ? '2027-01-01T10:00:00Z' : null });
      return route.fulfill({ status: 204 });
    }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await context.addInitScript((l) => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: l === 'ar' ? 'light' : 'dark', style: 'glass', look: 2, lang: l })), lang);
  await page.setViewportSize({ width, height: 900 });
  await openFixture(page, '/admin#home');
  const box = page.getByRole('region', { name: lang === 'ar' ? 'محتاج انتباهك' : 'Needs your attention' });
  await expect(box.locator('[data-alert]')).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.waitForTimeout(800).then(() => box.screenshot({ path: `${process.env.SHOTS}/alerts-${lang}-${width}.png` }));
  if (lang === 'en') {
    await expect(box.locator('[data-alert="codes_failed"]')).toContainText('40 codes failed out of 100');
    await expect(box.locator('[data-alert="goals_behind"]')).toContainText('New shops');
    return;
  }
  const codes = box.locator('[data-alert="codes_failed"]');
  await expect(codes).toContainText('خطر');
  await expect(codes).toContainText('٤٠ كود فشل من ١٠٠');
  await expect(codes).toContainText('النهارده وامبارح');
  await expect(box.locator('[data-alert="complaints_repeat"]')).toContainText('الحجز');
  await expect(box.locator('[data-alert="areas_empty"]')).toContainText('حلوان…');
  await codes.getByText('من غير مسؤول', { exact: true }).first().click();
  await codes.getByLabel('المسؤول').selectOption(ME);
  await codes.getByLabel('ملاحظة').fill('كلمت BeOn');
  await codes.getByRole('button', { name: 'احفظ', exact: true }).click();
  await expect(codes).toContainText('المسؤول: سارة');
  await codes.getByRole('button', { name: 'اقفله 7 أيام' }).click();
  await expect(box.getByText('مقفولة (١)')).toBeVisible();
  await expect(codes).toBeHidden();
  expect(saved).toEqual([{ p_key: 'codes_failed', p_assignee: ME, p_note: 'كلمت BeOn', p_closed: false }, { p_key: 'codes_failed', p_assignee: ME, p_note: 'كلمت BeOn', p_closed: true }]);
  await box.getByText('مقفولة (١)').click();
  await expect(codes).toContainText('مقفول لحد');
  await codes.getByText('المسؤول: سارة').click();
  await codes.getByRole('button', { name: 'افتحه تاني' }).click();
  await expect(box.getByText('مقفولة (١)')).toHaveCount(0);
});

test('alerts that cannot be read say so, never «no problem»', async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => {
    const args = route.request().postDataJSON() ?? {};
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['stats'], aal_ok: true } });
    if (name === 'admin_stats') return route.fulfill({ json: stats(args.p_from, args.p_to) });
    if (name === 'admin_alerts') return route.fulfill({ status: 500, json: { message: 'x' } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin#home');
  const box = page.getByRole('region', { name: 'محتاج انتباهك' });
  await expect(box).toContainText('الأرقام مش متاحة دلوقتي.');
  await expect(box).not.toContainText('مفيش مشكلة');
});
