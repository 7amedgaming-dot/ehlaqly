import { expect, test, type Page } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { ID, openFixture, useFixture } from './fixtures';

/** L05-20: every sheet takes the focus, keeps Tab inside, closes with Escape and gives the focus back (ModalKeys). */
const inside = (page: Page, sel: string) => page.evaluate((s) => !!document.activeElement?.closest(s), sel);

test('an admin drawer keeps the keyboard, and Escape on a question closes only the question', async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['shops.read', 'shops.edit'], aal_ok: true } });
    if (name === 'admin_crm_templates') return route.fulfill({ json: [{ key: 'a', title: 'ترحيب', text: 'أهلًا' }, { key: 'b', title: 'قديمة', text: 'رسالة قديمة' }] });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin#crm');
  const opener = page.getByRole('button', { name: 'عدّل رسايل واتساب' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeFocused();
  await expect(drawer.getByLabel('نص الرسالة')).toHaveCount(2);
  for (let i = 0; i < 15; i++) { await page.keyboard.press('Tab'); expect(await inside(page, '.drawer')).toBe(true); }
  await drawer.getByRole('button', { name: 'اقفل', exact: true }).focus();
  await page.keyboard.press('Shift+Tab');
  expect(await inside(page, '.drawer')).toBe(true);

  await drawer.getByLabel('نص الرسالة').first().fill('أهلًا بيك');
  await page.keyboard.press('Escape');
  const question = page.getByRole('alertdialog');
  await expect(question.getByRole('button').first()).toBeFocused();
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Tab'); expect(await inside(page, '.ask')).toBe(true); }
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(drawer.getByLabel('نص الرسالة').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await question.getByRole('button').first().click();
  await expect(drawer).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('the sign-in sheet over a booking closes with Escape and returns to its button', async ({ context, page }) => {
  await useFixture(context, 'customer', (name, route) => {
    const replies: Record<string, unknown> = {
      shop_public: { id: ID, slug: 'fixture', name: 'صالون الاختبار', area: 'المعادي', lat: 30, lng: 31, photos: [],
        hours: '', offer: null, rating_avg: 0, rating_count: 0, is_open: true, bookable: true, chairs: [], queue_len: 0, free_chairs: 1,
        google_place_id: null, mode: 'system', services: [{ key: 'hair', name: 'قص شعر', price: 90, duration_min: 25 }] },
      shop_loyalty: null, shop_book_window: { ahead_days: 7 },
      shop_queue_state: { now_open: true, reason: null, wait_min: 0, limit: null },
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await context.addInitScript(() => localStorage.removeItem('ehlaqly-auth'));
  await page.route('**/api/auth/unified-phone', (route) => route.fulfill({ json: { enabled: true } }));
  await openFixture(page, '/s/fixture');
  await page.locator('.customer-services .svc').first().click();
  await page.getByRole('button', { name: 'التالي: الميعاد', exact: true }).click();
  await page.getByRole('button', { name: 'التالي: التأكيد', exact: true }).click();
  const opener = page.getByRole('button', { name: 'عندك حساب؟ ادخل' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'ادخل بحسابك' });
  await expect(sheet).toBeVisible();
  for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); expect(await inside(page, '.sheet')).toBe(true); }
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(opener).toBeFocused();
});
