import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Booking Rules V4 7.3: numbers per salesperson, with sign-ups, use and payments kept apart.
const row = { id: null, name: null, total: false, leads: 40, contacted: 25, interested: 12, joined: 6, joined_paid: 2, join_days: 4.5, registered: 9, live: 7, working: 5, paid: 3, pay_days: 11, late: 4 };
const rows = [{ ...row, total: true }, { ...row, id: '00000000-0000-4000-8000-0000000000f1', name: 'مندوب المبيعات في القاهرة الكبرى', registered: 8, pay_days: null }, { ...row, registered: 1, late: 0 }];

for (const width of [320, 1280]) test(`sales numbers per person (${width}px)`, async ({ context, page }) => {
  const days: number[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['shops.read', 'shops.edit'], aal_ok: true } });
    if (name === 'admin_crm') return route.fulfill({ json: { counts: {}, due: 0, items: [] } });
    if (name === 'admin_sales_stats') { days.push(route.request().postDataJSON().p_days); return route.fulfill({ json: rows }); }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width, height: 900 });
  await openFixture(page, '/admin#crm');
  await page.getByRole('link', { name: 'أرقام فريق المبيعات' }).click();
  const shops = page.getByRole('region', { name: 'محلات اتسجلت في الفترة' });
  await expect(shops.getByRole('row')).toHaveCount(4);
  await expect(shops.getByRole('columnheader')).toHaveText(['الموظف', 'اتسجل', 'اشتراكه شغال', 'بيستخدم', 'دفع', 'أيام لحد أول دفع', 'متابعات متأخرة']);
  await expect(shops.getByRole('row').nth(2).getByRole('cell').nth(4)).toHaveText('—');   // no payment yet is not «0 days»
  await expect(page.getByRole('rowheader', { name: 'من غير مسؤول' })).toHaveCount(2);
  await page.getByLabel('الفترة', { exact: true }).selectOption('90');
  await expect.poll(() => days.at(-1)).toBe(90);
  await expect(shops).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/sales-${width}.png`, fullPage: true });
});

test('a member who only reads shops gets no sales numbers', async ({ context, page }) => {
  const asked: string[] = [];
  await useFixture(context, 'admin', (name, route) => {
    asked.push(name);
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['shops.read'], aal_ok: true } });
    if (name === 'admin_crm') return route.fulfill({ json: { counts: {}, due: 0, items: [] } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin#crm?view=sales');
  await expect(page.getByRole('heading', { name: 'متابعة المحلات' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'أرقام فريق المبيعات' })).toHaveCount(0);
  expect(asked).not.toContain('admin_sales_stats');
});
