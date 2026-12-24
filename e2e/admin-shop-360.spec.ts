import { expect, test } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { openFixture, useFixture } from './fixtures';

// A3.8: the shop's 360° panel shows overview, bookings, reviews, notes and audit tabs, and fits a 320 px phone in both directions.
const perms = ['stats', 'shops.read', 'bookings.read', 'moderation', 'audit.read'];

for (const lang of ['ar', 'en'] as const) {
  test(`admin shop 360 panel tabs fit 320 px (${lang})`, async ({ context, page }) => {
    await useFixture(context, 'admin', (name, route) => {
      if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms, aal: 'aal2', aal_ok: true, recent_mfa: true } });
      if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
    });
    await context.addInitScript((l) => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'light', style: 'pro', look: 2, lang: l })), lang);
    await page.setViewportSize({ width: 320, height: 800 });
    await openFixture(page, '/admin#shops');
    await expect(page.locator('.admin-tabs [aria-current="page"]').first()).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: '00000000-0000-0000-0000-0000000000a1' })));
    const panel = page.getByRole('dialog');
    const tabs = panel.getByRole('tablist');
    await expect(tabs.getByRole('tab')).toHaveCount(5);
    await expect(panel.getByText('facebook · landing')).toBeVisible();
    await expect(panel).toContainText(lang === 'ar' ? /آخر استخدام للتطبيققبل ٩ أيام/ : /Last used the app9 days ago/);
    await expect(panel).toContainText(lang === 'ar' ? 'متجمد من' : 'Frozen since');
    if (process.env.SHOTS) await panel.screenshot({ path: `${process.env.SHOTS}/shop-${lang}.png` });
    for (const [i, text] of [[1, /أحمد عبد العزيز|أحمد/], [2, /حلاقة ممتازة/], [3, /الباقة الاحترافية/], [4, /محمد عبد الرحمن/]] as const) {
      await tabs.getByRole('tab').nth(i).click();
      await expect(tabs.getByRole('tab').nth(i)).toHaveAttribute('aria-selected', 'true');
      await expect(panel.getByText(text).first()).toBeVisible();
      await expect.poll(() => panel.evaluate((el) => el.scrollWidth - el.clientWidth), { message: `panel overflow on tab ${i} (${lang})` }).toBeLessThanOrEqual(1);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    }
  });
}
