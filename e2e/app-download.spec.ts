import { expect, test } from '@playwright/test';

/** «نزّل التطبيق»: the landing links to /app, which opens the visitor's own device first, with a big button and pictured steps. */
test('landing links to the download page; a computer visitor gets the computer steps first', async ({ page }) => {
  await page.goto('/');
  const link = page.getByTestId('landing-download-page');
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await expect(page).toHaveURL(/\/app$/);
  const pc = page.locator('#computer');
  await expect(pc).toHaveAttribute('data-mine', '1');
  await expect(pc).toHaveAttribute('open', '');
  await expect(pc.getByRole('button', { name: /ثبّت احلقلي على الكمبيوتر/ })).toBeVisible();
  await expect(pc.locator('.dl-steps > li')).toHaveCount(4);
  await expect(pc.locator('.dl-steps svg[role="img"]')).toHaveCount(4);
  // other devices stay closed until picked, and a chip opens its section
  const android = page.locator('#android');
  await expect(android).not.toHaveAttribute('open', '');
  await page.locator('.dl-chips a[href="#android"]').click();
  await expect(android).toHaveAttribute('open', '');
  await expect(android.getByRole('link', { name: /نزّل الأبليكيشن/ })).toHaveAttribute('href', '/ehlaqly.apk');
  await expect(android.locator('.dl-steps > li')).toHaveCount(5);
  // Google Play is not public yet: «قريبًا», no store link
  await expect(page.locator('#play').getByRole('button', { name: /قريبًا/ })).toBeDisabled();
  await expect(page.locator('a[href*="play.google.com"]')).toHaveCount(0);
});

for (const [device, userAgent, id] of [
  ['Android', 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36', 'android'],
  ['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1', 'iphone'],
] as const) {
  test(`${device} visitor sees the ${id} section first and open`, async ({ browser }) => {
    const context = await browser.newContext({ userAgent, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      await page.goto('/app');
      const mine = page.locator(`#${id}`);
      await expect(mine).toHaveAttribute('data-mine', '1');
      await expect(mine).toHaveAttribute('open', '');
      await expect(page.locator('#computer')).not.toHaveAttribute('open', '');
      const [a, b] = await Promise.all([mine.boundingBox(), page.locator('#computer').boundingBox()]);
      expect(a!.y).toBeLessThan(b!.y);
      await expect(mine.locator('.dl-big')).toBeVisible();
      await expect(mine.locator('.dl-steps svg[role="img"]')).toHaveCount(5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    } finally { await context.close(); }
  });
}
