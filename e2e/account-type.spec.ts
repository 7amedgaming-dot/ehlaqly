import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';

test('customer can find and open the barber account conversion from my account', async ({ context, page }) => {
  await useFixture(context, 'customer');
  await openFixture(page, '/account');
  await page.locator('summary').filter({ hasText: 'الخصوصية والأمان' }).click();
  const change = page.getByRole('button', { name: 'خليه حساب حلاق' });
  await expect(change).toBeVisible();
  await change.click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'إلغاء' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(change).toBeVisible();
});

test('account type remains available in settings', async ({ context, page }) => {
  await useFixture(context, 'customer');
  await openFixture(page, '/settings#s-account');
  await expect(page.getByRole('button', { name: 'خليه حساب حلاق' })).toBeVisible();
});
