import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';

test('Arabic and English both render with the self-hosted Montserrat Arabic Bold face', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await useFixture(context, 'customer');
  await openFixture(page, '/settings');

  const browser = await context.newCDPSession(page);
  await browser.send('DOM.enable');
  await browser.send('CSS.enable');

  for (const [lang, dir] of [['ar', 'rtl'], ['en', 'ltr']]) {
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('html')).toHaveAttribute('dir', dir);

    await expect.poll(async () => {
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const { root } = await browser.send('DOM.getDocument');
      const { nodeId } = await browser.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#s-lang' });
      const { fonts } = await browser.send('CSS.getPlatformFontsForNode', { nodeId });
      return fonts.find((font) => font.isCustomFont && font.glyphCount > 0)?.postScriptName;
    }).toBe('Montserrat-Arabic-Bold');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(361);

    if (lang === 'ar') await page.getByRole('button', { name: 'English', exact: true }).click();
  }
});