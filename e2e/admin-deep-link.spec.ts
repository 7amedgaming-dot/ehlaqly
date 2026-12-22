import { expect, test } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { useFixture } from './fixtures';

// Payment e-mails to the team link to /admin#payments: signing in first must not lose the section.
test('a signed-out admin link keeps its section on the way to the sign-in page', async ({ page }) => {
  await page.goto('/admin#payments');
  await expect(page).toHaveURL(/\/admin\/login#payments$/);
});

test('after sign-in the link opens its section, and the search box is a labelled combobox', async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['stats', 'shops.read', 'payments', 'plans.read'], aal: 'aal2', mfa_enrolled: true, mfa_required: false, aal_ok: true, recent_mfa: true } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.goto('/admin/login#payments');
  await expect(page).toHaveURL(/\/admin#payments$/);
  await expect(page.locator('.admin-tabs .tool-tab.on')).toContainText('المدفوعات والباقات');
  await expect(page.getByRole('combobox', { name: 'دوّر في كل لوحة الإدارة' })).toHaveAttribute('aria-expanded', 'false');
});
