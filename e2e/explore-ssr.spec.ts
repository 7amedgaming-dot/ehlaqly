import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';

/** /explore has its shops in the HTML (Google, slow phones), and they stay until the customer chooses a place. */
test('/explore shows shops and areas without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 360, height: 850 } });
  const page = await context.newPage();
  await page.goto('/explore');
  await expect(page).toHaveTitle(/حلاقين قريبين منك/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/explore$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('احجز دورك عند الحلاق');
  await expect(page.locator('.area-shop')).toHaveCount(1);   // the «everywhere» trial shop is not listed
  await expect(page.locator('.area-shop')).toHaveAttribute('href', '/s/fixture-explore');
  await expect(page.locator('.area-shop')).toContainText('80');
  await expect(page.getByRole('link', { name: 'حلاق في المعادي' })).toHaveAttribute('href', '/area/maadi');
  // a shop name can't close the data block
  const data = JSON.parse(await page.locator('main script[type="application/ld+json"]').textContent() ?? '');
  expect(data.itemListElement).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await context.close();
});

test('the list stays under the location question and leaves when the customer browses', async ({ context, page }) => {
  await useFixture(context, 'customer', undefined, { askLocation: true });
  await context.route('**/api/nearby**', (route) => route.fulfill({ json: { google: 'off', located: false, radius: 5, total: 0, offset: 0, shops: [] } }));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openFixture(page, '/explore');
  const ask = page.getByRole('dialog', { name: 'حلاقك أقرب ليك' });
  await expect(ask).toBeVisible();
  await expect(page.locator('.area-shop')).toHaveCount(1);
  await expect(page.locator('h1')).toHaveCount(1);
  await ask.getByRole('button', { name: 'مش دلوقتي' }).click();
  await expect(page.getByText('لسه مفيش حلاقين في النطاق ده.')).toBeVisible();
  await expect(page.locator('.area-shop')).toHaveCount(0);
  expect(errors).toEqual([]);
});