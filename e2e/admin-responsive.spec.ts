import { expect, test } from '@playwright/test';
import { adminReplies, integrations } from './admin-fixtures';
import { openFixture, useFixture } from './fixtures';

// A3.2: every admin section at six widths, RTL/LTR, light/dark: it renders (no error screen) and never scrolls sideways.
const widths = [320, 375, 768, 1024, 1440, 1920];
const perms = ['stats', 'shops.read', 'shops.edit', 'accounts.read', 'accounts.delete', 'moderation', 'payments', 'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read', 'platform', 'support.tickets', 'bookings.read'];
const tabs = ['home', 'shops', 'crm', 'accounts', 'bookings', 'reviews', 'map', 'payments', 'books', 'notices', 'content', 'help', 'integrations', 'security'];

for (const tab of tabs) {
  test(`admin #${tab} renders and stays within the viewport at six widths in RTL/LTR and light/dark`, async ({ context, page }) => {
    test.setTimeout(120_000);
    await useFixture(context, 'admin', (name, route) => {
      if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms, aal: 'aal2', mfa_enrolled: true, mfa_required: false, aal_ok: true, recent_mfa: true } });
      if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
    });
    await context.route('**/api/admin/integrations', (route) => route.fulfill({ json: integrations }));
    await context.addInitScript(() => {
      if (!localStorage.getItem('ehlaqly:prefs')) localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'light', style: 'pro', look: 2, lang: 'ar' }));
    });
    await page.setViewportSize({ width: 320, height: 900 });
    await openFixture(page, `/admin#${tab}`);
    await page.waitForLoadState('networkidle');

    for (const lang of ['ar', 'en'] as const) {
      if (lang === 'en') {
        await page.evaluate(() => {
          const prefs = JSON.parse(localStorage.getItem('ehlaqly:prefs') || '{}');
          localStorage.setItem('ehlaqly:prefs', JSON.stringify({ ...prefs, lang: 'en' }));
        });
        await page.reload();
        await page.waitForLoadState('networkidle');
        await expect.poll(() => page.locator('html').getAttribute('dir')).toBe('ltr');
      }
      // the admin section nav only: sections like #books carry their own period tablist
      await expect(page.locator('.admin-tabs [aria-current="page"]')).toHaveCount(1);
      await expect(page.getByRole('button', { name: /جرّب تاني|Try again/ })).toHaveCount(0);
      if (tab === 'home' && lang === 'ar') {
        await page.getByRole('combobox', { name: 'الفترة' }).selectOption('custom');
        await expect(page.getByLabel('من تاريخ')).toBeVisible();
        await expect(page.getByLabel('لحد تاريخ')).toBeVisible();
      }

      for (const theme of ['light', 'dark'] as const) {
        await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
        for (const width of widths) {
          await page.setViewportSize({ width, height: 900 });
          await expect.poll(async () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
            message: `horizontal overflow in #${tab} at ${width}px (${lang}, ${theme})`,
          }).toBeLessThanOrEqual(1);
        }
      }
    }
  });
}
