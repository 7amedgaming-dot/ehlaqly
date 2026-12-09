import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

test('shop moderation keeps visibility, suspension and shop details separate', async ({ context, page }) => {
  const shop = { id: ID, name: 'صالون الاختبار', slug: 'fixture', area: 'المعادي', state: 'active', is_verified: true, owner: 'صاحب المحل',
    booking_30d: 1, rating_avg: 0, rating_count: 0, created_at: '2026-12-04T10:00:00Z', admin_hidden: false, admin_suspended: false };
  const actions: { p_action: string; p_reason: string | null }[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['shops.read', 'shops.edit'], aal_ok: true } });
    if (name === 'admin_shops') return route.fulfill({ json: [shop] });
    if (name === 'admin_shop_edit_identity') {
      const data = route.request().postDataJSON();
      shop.name = data.p_name;
      shop.area = data.p_area;
      return route.fulfill({ json: null });
    }
    if (name === 'admin_shop_set_control') {
      const data = route.request().postDataJSON();
      actions.push(data);
      if (data.p_action === 'hide' || data.p_action === 'show') shop.admin_hidden = data.p_action === 'hide';
      if (data.p_action === 'suspend' || data.p_action === 'restore') shop.admin_suspended = data.p_action === 'suspend';
      return route.fulfill({ json: null });
    }
  });
  await page.setViewportSize({ width: 390, height: 850 });
  await openFixture(page, '/admin#shops');
  await page.getByText('إجراءات', { exact: true }).click();   // the «⋯» menu holds the shop actions
  await page.getByRole('button', { name: 'عدّل بيانات المحل' }).click();
  await page.getByRole('textbox', { name: 'اسم المحل', exact: true }).fill('صالون تجربة معدل');
  await page.getByRole('button', { name: 'احفظ', exact: true }).click();
  await expect(page.getByText('صالون تجربة معدل', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'اخفي المحل عن الزبائن' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByRole('button', { name: 'أيوه' }).click();
  await expect(page.getByText('المحل مخفي عن الزبائن', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'علّق المحل', exact: true }).click();
  await dialog.getByRole('textbox').fill('مراجعة بيانات');
  await dialog.getByRole('button', { name: 'تمام' }).click();
  await expect(page.getByText('المحل معلّق', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'اظهر المحل للزبائن' }).click();
  await expect(page.getByText('المحل مخفي عن الزبائن', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'صفحته' })).toHaveCount(0);
  await page.getByRole('button', { name: 'رجّع المحل', exact: true }).click();
  await dialog.getByRole('textbox').fill('المراجعة خلصت');
  await dialog.getByRole('button', { name: 'تمام' }).click();
  await expect(page.getByRole('link', { name: 'صفحته' })).toBeVisible();
  expect(actions.map(({ p_action, p_reason }) => [p_action, p_reason])).toEqual([
    ['hide', null], ['suspend', 'مراجعة بيانات'], ['show', null], ['restore', 'المراجعة خلصت'],
  ]);
});
