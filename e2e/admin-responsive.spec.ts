import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';

const widths = [320, 375, 768, 1024, 1440, 1920];
const perms = ['stats', 'shops.read', 'shops.edit', 'accounts.read', 'accounts.delete', 'moderation', 'payments', 'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read', 'platform', 'support.tickets', 'bookings.read'];

test('admin shell and home stay within the viewport at six widths in RTL/LTR and light/dark', async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms, aal: 'aal2', mfa_enrolled: true, mfa_required: false, aal_ok: true, recent_mfa: true } });
  });
  await context.addInitScript(() => {
    localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'light', style: 'pro', lang: 'ar' }));
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await openFixture(page, '/admin');
  await expect(page.getByRole('tablist', { name: 'أقسام الإدارة' })).toBeVisible();
  await expect(page.locator('[role="tab"][aria-selected="true"]')).toHaveCount(1);

  for (const lang of ['ar', 'en'] as const) {
    if (lang === 'en') {
      await context.addInitScript(() => {
        const prefs = JSON.parse(localStorage.getItem('ehlaqly:prefs') || '{}');
        prefs.lang = 'en';
        localStorage.setItem('ehlaqly:prefs', JSON.stringify(prefs));
      });
      await page.reload();
      await expect.poll(() => page.locator('html').getAttribute('dir')).toBe('ltr');
    }

    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((value) => {
        const prefs = JSON.parse(localStorage.getItem('ehlaqly:prefs') || '{}');
        prefs.theme = value;
        localStorage.setItem('ehlaqly:prefs', JSON.stringify(prefs));
        document.documentElement.setAttribute('data-theme', value);
      }, theme);

      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(async () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
          message: `horizontal overflow in #home at ${width}px (${lang}, ${theme})`,
        }).toBeLessThanOrEqual(1);
      }
    }
  }
});
