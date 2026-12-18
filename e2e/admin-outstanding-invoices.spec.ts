import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { openFixture, useFixture } from './fixtures';

test('pending invoice follow-up is filtered, ordered and clearly separate from received income', async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['books'], aal_ok: true } });
    if (name === 'admin_books') return route.fulfill({ json: {
      revenue_egp: 0, revenue_usd: 0, invoices: 0, discounts_egp: 0, mrr_egp: 0, expenses: 0, profit_egp: 0,
      by_month: [], by_plan: [], by_method: [], shops: {}, overdue: [], expenses_by_category: [], expense_list: [],
      unpaid: [
        { id: 'invoice-a', shop: 'صالون ألف', plan: 'الأساسي', egp: 500, created_at: '2026-12-01T10:00:00Z', submitted: false, days: 14 },
        { id: 'invoice-b', shop: 'صالون باء', plan: 'الاحترافي', egp: 700, created_at: '2026-12-10T10:00:00Z', submitted: true, days: 5 },
      ],
    } });
    if (name === 'admin_ledger') return route.fulfill({ json: { treasuries: [], entries: [] } });
  });
  await page.setViewportSize({ width: 375, height: 900 });
  await openFixture(page, '/admin#books');
  await page.getByRole('group', { name: 'السيستم المالي لاحلقلي' }).getByRole('button', { name: 'الفواتير', exact: true }).click();
  const box = page.getByRole('region', { name: 'متابعة الفواتير المعلقة' });
  await expect(box.getByText('إرسال الإثبات لا يعني تحصيل المبلغ، والفاتورة المعلقة ليست مديونية مؤكدة.', { exact: false })).toBeVisible();
  const rows = box.locator('[data-pending-invoice]');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toHaveAttribute('data-pending-invoice', 'invoice-a');
  await box.getByLabel('الترتيب', { exact: true }).selectOption('newest');
  await expect(rows.first()).toHaveAttribute('data-pending-invoice', 'invoice-b');
  await box.getByLabel('حالة إثبات التحويل', { exact: true }).selectOption('submitted');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-pending-invoice', 'invoice-b');
  const download = page.waitForEvent('download');
  await box.getByRole('button', { name: 'CSV', exact: true }).click();
  const file = await (await download).path();
  const csv = await readFile(file, 'utf8');
  expect(csv).toContain('invoice-b');
  expect(csv).toContain('صالون باء');
  expect(csv).not.toContain('invoice-a');
  expect(csv).not.toContain('صالون ألف');
  await box.getByRole('searchbox').fill('invoice-a');
  await expect(rows).toHaveCount(0);
  await expect(box.getByText('مفيش فواتير معلقة مطابقة.')).toBeVisible();
  await box.getByLabel('حالة إثبات التحويل', { exact: true }).selectOption('all');
  await expect(rows.first()).toHaveAttribute('data-pending-invoice', 'invoice-a');
  await expect(rows).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
