import { expect, test } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { openFixture, useFixture } from './fixtures';

for (const allowed of [true, false]) {
  test('marketing snapshot respects coupons permission: ' + allowed, async ({ context, page }) => {
    let campaignCalls = 0;
    await useFixture(context, 'admin', (name, route) => {
      if (name === 'platform_me') return route.fulfill({ json: { role: 'custom:fixture', perms: allowed ? ['stats', 'coupons'] : ['stats'], aal: 'aal2', mfa_enrolled: true, mfa_required: false, aal_ok: true, recent_mfa: true } });
      if (name === 'admin_campaigns') campaignCalls++;
      if (name === 'admin_referral_settings') return route.fulfill({ json: { rewards: [{ status: 'applied' }, { status: 'pending' }] } });
      if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
    });
    await context.addInitScript(() => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'light', lang: 'ar' })));
    await page.setViewportSize({ width: 320, height: 900 });
    await openFixture(page, '/admin#home');
    const region = page.getByRole('region', { name: 'ملخص التسويق والدعوات' });
    await expect(page.getByRole('button', { name: 'لوحة المعلومات' })).toBeVisible();
    if (allowed) {
      await expect(region.getByText('كوبونات صادرة', { exact: true })).toBeVisible();
      await expect(region.getByText('قيمة الكوبونات المستخدمة', { exact: true })).toBeVisible();
      await expect(region.getByRole('button', { name: 'CSV', exact: true })).toBeVisible();
      await expect(region.getByText(/ليست إنفاق إعلانات/)).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    } else {
      await expect(region).toHaveCount(0);
      expect(campaignCalls).toBe(0);
    }
  });
}
