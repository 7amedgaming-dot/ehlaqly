import { expect, test } from '@playwright/test';

for (const path of ['/login', '/login?as=barber']) {
  test(`light is default on a dark device and manual dark survives reload: ${path}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const toggle = page.locator('.login-theme-toggle');
    await toggle.getByRole('button', { name: 'غامق', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await toggle.getByRole('button', { name: 'فاتح', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });
}
