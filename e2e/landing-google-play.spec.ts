import { expect, test } from '@playwright/test';

const PLAY = 'https://play.google.com/store/apps/details?id=com.ehlaqly.app';

/** L07-03: «نزّل من Google Play» takes the place of «حمّل التطبيق», in the same button style (owner 2026-12-21). */
test('landing links to Google Play from the hero, #download and the footer', async ({ page }) => {
  await page.goto('/');
  const hero = page.getByTestId('hero-play');
  await expect(hero).toHaveText('نزّل من Google Play');
  await expect(page.getByText('حمّل التطبيق', { exact: true })).toHaveCount(0);
  // same size and look as «سجّل دلوقتي» next to it
  const [a, b] = await Promise.all([hero.boundingBox(), page.locator('.signature-hero .signature-actions > a').first().boundingBox()]);
  expect(Math.round(a!.height)).toBe(Math.round(b!.height));
  await expect(hero).toHaveClass(/\bbtn\b/);
  await expect(hero.locator('svg')).toHaveCount(1);
  for (const id of ['hero-play', 'download-play', 'footer-play']) {
    const link = page.getByTestId(id);
    await link.scrollIntoViewIfNeeded();
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', PLAY);
    await expect(link).toHaveAttribute('rel', /noopener/);
  }
  await expect(page.getByText('Google Play · قريبًا')).toHaveCount(0);
  await expect(page.locator('.signature-copyright')).toContainText('Google LLC');
});

test('English landing says «Get it on Google Play»', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'تغيير اللغة إلى الإنجليزية' }).click();
  await expect(page.getByTestId('hero-play')).toHaveText('Get it on Google Play');
});
