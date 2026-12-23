import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// L07 suggestion 5: the team finds the shops that have no photo, to help them add one.
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const row = (n: number, name: string) => ({ id: id(n), name, area: 'المعادي', owner: 'محمد', phone: '01000000001', stage: 'trial',
  priority: 'normal', owner_staff: null, owner_staff_name: null, next_follow_up: null, lost_reason: null, last_note: null });

for (const failed of [false, true]) test(`CRM: ${failed ? 'the photo filter stays away when photos cannot be read' : 'shops without a photo'}`, async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['shops.read'], aal_ok: true } });
    if (name === 'admin_crm') return route.fulfill({ json: { counts: { trial: 3 }, due: 0, items: [row(1, 'صالون بصورة'), row(2, 'صالون من غير'), row(3, 'صالون مخفي')] } });
    // the hidden shop is not readable for this role: it must not be called «no photo»
    if (name === 'shops') return failed ? route.fulfill({ status: 400, json: { code: '42501', message: 'no' } })
      : route.fulfill({ json: [{ id: id(1), photos: ['https://example.test/a.jpg'] }, { id: id(2), photos: [] }] });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await openFixture(page, '/admin#crm');
  const board = page.getByRole('region', { name: 'لوحة متابعة المحلات' });
  await expect(board.getByText('صالون مخفي')).toBeVisible();
  const chip = page.getByRole('button', { name: /من غير صورة/ });
  if (failed) { await expect(chip).toHaveCount(0); return; }
  await expect(chip).toContainText('(1)');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(board.locator('.crm-card')).toHaveCount(1);
  await expect(board.locator('.crm-card')).toContainText('صالون من غير');
  await expect(page.getByText(/١ محل مش ظاهر للزباين/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await chip.click();
  await expect(board.locator('.crm-card')).toHaveCount(3);
});
