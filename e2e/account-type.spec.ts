import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';

test('a customer finds the account type inside privacy and security in my account', async ({ context, page }) => {
  await useFixture(context, 'customer');
  await page.setViewportSize({ width: 320, height: 800 });
  await openFixture(page, '/account');
  const change = page.getByRole('button', { name: 'خليه حساب حلاق' });
  const privacy = page.getByText('الخصوصية والأمان', { exact: true });
  await expect(privacy).toBeVisible();
  await expect(change).toBeHidden();
  await privacy.click();
  await expect(change).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await change.click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'إلغاء' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(change).toBeVisible();
});

for (const { role, label } of [{ role: 'customer', label: 'خليه حساب حلاق' }, { role: 'barber', label: 'خليه حساب زبون' }] as const) {
  test(`settings keep the ${role}'s account type inside privacy and security`, async ({ context, page }) => {
    await useFixture(context, role);
    await openFixture(page, '/settings#s-account');
    const privacy = page.getByRole('region', { name: 'الخصوصية والأمان' });
    await expect(privacy.getByRole('button', { name: label })).toBeVisible();
    await expect(privacy.getByRole('link', { name: 'مسح الحساب' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'مسح الحساب' })).toHaveCount(1);
  });
}
