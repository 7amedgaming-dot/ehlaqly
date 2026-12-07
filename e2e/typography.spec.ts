import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';

test('Arabic uses self-hosted Cairo and English keeps the existing font', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await useFixture(context, 'customer');
  await openFixture(page, '/account');

  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('body')).toHaveCSS('font-family', /^"Cairo Variable"/);
  const fontFaces = await page.evaluate(async () => {
    const fonts = await document.fonts.load('600 16px "Cairo Variable"', 'حسابي');
    return fonts.map((font) => ({ status: font.status, range: font.unicodeRange }));
  });
  expect(fontFaces).toEqual(expect.arrayContaining([{
    status: 'loaded',
    range: expect.stringMatching(/U\+600-6FF/i),
  }]));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(361);

  await page.evaluate(() => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ lang: 'en' })));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('body')).not.toHaveCSS('font-family', /Cairo Variable/);
});