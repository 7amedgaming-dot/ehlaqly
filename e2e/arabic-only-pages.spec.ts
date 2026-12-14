import { expect, test } from '@playwright/test';

/** R3.5: legal and SEO pages are Arabic only. With English picked (<html dir="ltr">) they must still read right to left. */
for (const path of ['/barbers', '/app', '/privacy', '/terms']) {
  test(`${path} stays right to left for an English visitor`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ lang: 'en' })));
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    const h1 = page.locator('h1').first();
    await expect(h1).toBeVisible();
    expect(await h1.evaluate((e) => getComputedStyle(e).direction)).toBe('rtl');
  });
}
