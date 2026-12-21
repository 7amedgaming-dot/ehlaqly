import { expect, test } from '@playwright/test';

const PLAY = 'https://play.google.com/store/apps/details?id=com.ehlaqly.app';

/** L07-03 (owner 2026-12-21): «احصل عليه من Google Play» like the known badge, in احلقلي's button style, the main
 *  download; «حمّل التطبيق» stays next to it for other devices. */
test('landing links to Google Play from the hero, #download and the footer', async ({ page }) => {
  await page.goto('/');
  const hero = page.getByTestId('hero-play');
  await expect(hero).toHaveAccessibleName('احصل عليه من Google Play');
  await expect(hero).not.toHaveClass(/ghost/);
  await expect(page.getByTestId('hero-download-page')).toHaveAttribute('href', '/app');
  await expect(page.getByTestId('hero-download-page')).toHaveClass(/ghost/);
  // same size as «سجّل دلوقتي» next to it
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

test('English landing says «GET IT ON Google Play»', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'تغيير اللغة إلى الإنجليزية' }).click();
  await expect(page.getByTestId('hero-play')).toHaveAccessibleName('GET IT ON Google Play');
});
