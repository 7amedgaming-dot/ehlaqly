import { expect, test } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { openFixture, useFixture } from './fixtures';

const open = async (context: Parameters<typeof useFixture>[0], page: Parameters<typeof openFixture>[0], report: unknown) => {
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'admin_subscription_report') return report ? route.fulfill({ json: report }) : route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'missing' } });
    if (name === 'admin_ledger') return route.fulfill({ json: { treasuries: [], entries: [] } });
    if (name in adminReplies) return route.fulfill({ json: adminReplies[name as keyof typeof adminReplies] });
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await openFixture(page, '/admin#books');
  await page.getByRole('group', { name: 'السيستم المالي لاحلقلي' }).getByRole('button', { name: 'التقارير', exact: true }).click();
  return page.getByRole('region', { name: 'الاشتراكات ونقطة التعادل' });
};

test('the finance reports show paying after free, renewals, reasons and break-even', async ({ context, page }) => {
  const box = await open(context, page, adminReplies.admin_subscription_report);
  await expect(box.locator('[data-kpi="trial"]')).toContainText('٣ من ١٢ (٢٥%)');
  await expect(box.locator('[data-kpi="renewal"]')).toContainText('٤ من ٥ (٨٠%)');
  await expect(box.locator('[data-kpi="renewal"]')).toContainText('٢ لسه في المهلة');
  await expect(box.getByText('المحل قفل')).toBeVisible();
  await expect(box.getByText('٩ محل', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.SHOTS) await box.screenshot({ path: `${process.env.SHOTS}/sub-report.png` });
});

test('nothing to count says so instead of 0%, and a missing function is not shown as zero', async ({ context, page }) => {
  const empty = { ...(adminReplies.admin_subscription_report as object), trial: { paid: 0, left: 0 }, renewal: { renewed: 0, waiting: 0, lost: 0 }, fixed_monthly: 0, break_even: [{ plan: 'بلس', egp: 1000, shops: null }] };
  const box = await open(context, page, empty);
  await expect(box.locator('[data-kpi="trial"]')).toContainText('مفيش فترة مجانية خلصت');
  await expect(box.locator('[data-kpi="renewal"]')).toContainText('مفيش اشتراك مدفوع خلص');
  await expect(box.getByText(/سجّل المصاريف الثابتة/)).toBeVisible();
  await expect(box).not.toContainText('٠%');
});

test('before the migration the section says the numbers are not available', async ({ context, page }) => {
  const box = await open(context, page, null);
  await expect(box.getByText('الأرقام مش متاحة دلوقتي.')).toBeVisible();
});
