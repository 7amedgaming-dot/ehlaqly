import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

test('offline reopen shows cached public shop names only on customer discovery', async ({ context, page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.evaluate(() => {
    localStorage.setItem('ehlaqly:nearby:last-page', JSON.stringify({
      at: Date.now(), areaLabel: 'الدقي',
      data: { shops: [{ name: 'صالون محفوظ', isOpen: true, minPrice: 50 }] },
    }));
  });
  await context.setOffline(true);
  await page.goto('/explore');
  await expect(page.getByRole('heading', { name: 'مفيش إنترنت دلوقتي' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /آخر حلاقين ظهروا لك.*الدقي/ })).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveText('صالون محفوظ');
  await expect(page.getByText('50', { exact: true })).toHaveCount(0);
  await page.goto('/barber');
  await expect(page).toHaveURL(/\/barber$/);
  await expect(page.getByRole('heading', { name: 'مفيش إنترنت دلوقتي' })).toBeVisible();
  await expect(page.getByText('صالون محفوظ')).toHaveCount(0);
  await context.setOffline(false);
  await expect(page.getByRole('heading', { name: 'مفيش إنترنت دلوقتي' })).toHaveCount(0);
});
