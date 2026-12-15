import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';

// A3.8 part 2: shops table, one confirm sheet for a bulk action, CSV export of the filtered list.
test('admin shops table: tick shops, hide them in one action after one confirm, export CSV', async ({ context, page }) => {
  const base = { slug: 'x', area: 'المعادي', state: 'active', plan: 'pro', is_verified: true, owner: 'صاحب', phone: '01000000000', badge: false,
    everywhere: false, is_open: true, bookings_30d: 3, rating_avg: 4.5, rating_count: 2, created_at: '2026-12-04T10:00:00Z', deleted_at: null,
    admin_hidden: false, admin_suspended: false, usage_pct: 20 };
  const shops = [
    { ...base, id: '00000000-0000-0000-0000-0000000000b1', shop_code: 1001, name: 'صالون أ' },
    { ...base, id: '00000000-0000-0000-0000-0000000000b2', shop_code: 1002, name: 'صالون ب' },
    { ...base, id: '00000000-0000-0000-0000-0000000000b3', shop_code: 1003, name: 'صالون ج', admin_hidden: true },
  ];
  const calls: { p_shop: string; p_action: string }[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['shops.read', 'shops.edit'], aal_ok: true } });
    if (name === 'admin_shops') return route.fulfill({ json: shops });
    if (name === 'admin_shop_set_control') {
      const data = route.request().postDataJSON();
      calls.push({ p_shop: data.p_shop, p_action: data.p_action });
      const s = shops.find((x) => x.id === data.p_shop)!;
      s.admin_hidden = data.p_action === 'hide';
      return route.fulfill({ json: null });
    }
  });
  await page.setViewportSize({ width: 375, height: 850 });
  await openFixture(page, '/admin#shops');
  await page.getByRole('button', { name: 'جدول', exact: true }).click();
  const table = page.locator('.admin-shops-table');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await table.getByRole('checkbox', { name: 'اختار كل المحلات اللي ظاهرة' }).check();
  const bar = page.getByRole('region', { name: 'إجراء على المحلات المختارة' });
  await expect(bar).toContainText('٣');
  await bar.locator('[data-bulk="hide"]').click();
  const dialog = page.getByRole('alertdialog');
  // The one already hidden is skipped: the sheet names two shops.
  await expect(dialog).toContainText('٢');
  await dialog.getByRole('button', { name: 'إلغاء' }).click();
  expect(calls).toEqual([]);
  await bar.locator('[data-bulk="hide"]').click();
  await dialog.getByRole('button', { name: 'اخفي المحلات عن الزبائن' }).click();
  await expect(page.getByRole('status')).toContainText('٢');
  expect(calls.map((c) => c.p_action)).toEqual(['hide', 'hide']);
  expect(calls.map((c) => c.p_shop).sort()).toEqual([shops[0].id, shops[1].id]);
  await expect(bar).toHaveCount(0);

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'صدّر CSV' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^ehlaqly-shops-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await (await download.createReadStream()).toArray().then((parts) => Buffer.concat(parts).toString('utf8'));
  expect(csv.split('\r\n')).toHaveLength(4);
  expect(csv).toContain('صالون ب');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
