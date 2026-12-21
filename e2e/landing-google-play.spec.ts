import { expect, test } from '@playwright/test';

const PLAY = 'https://play.google.com/store/apps/details?id=com.ehlaqly.app';

/** احلقلي is on Google Play: the landing shows Google's official badge in the hero, the download section and the footer. */
test('landing shows the official Google Play badge in the hero and the footer', async ({ page }) => {
  await page.goto('/');
  for (const id of ['hero-play', 'download-play', 'footer-play']) {
    const badge = page.getByTestId(id);
    await badge.scrollIntoViewIfNeeded();
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAttribute('href', PLAY);
    await expect(badge).toHaveAttribute('rel', /noopener/);
    const img = badge.getByRole('img', { name: 'احصل عليه من Google Play' });
    await expect(img).toHaveAttribute('src', '/badges/google-play-ar.png');
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    expect((await img.boundingBox())!.height).toBeGreaterThanOrEqual(56);   // Google: about 40px of visible badge at least
  }
  await expect(page.getByText('Google Play · قريبًا')).toHaveCount(0);
  await expect(page.locator('.signature-copyright')).toContainText('Google LLC');
});

test('English landing uses the English badge', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'تغيير اللغة إلى الإنجليزية' }).click();
  await expect(page.getByTestId('hero-play').getByRole('img', { name: 'Get it on Google Play' })).toHaveAttribute('src', '/badges/google-play-en.png');
});
