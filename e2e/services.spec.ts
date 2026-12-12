import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/** Ehlaqly 2.0 «اختيار الخدمات»: the ready list with ticks and a price per ticked service; only changes are saved. */
const svc = (key: string, name: string, price: number, offered: boolean) => ({
  key, name, duration_min: 30, price, custom: false, chair_id: null, listed: offered, active: offered, offered,
  description: '', photo_url: null, category: null,
});

test('the owner ticks services and sets their prices in one list', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  const saved: Record<string, unknown>[] = [];
  let batches = 0;
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'services'); }, { id: ID });
  await useFixture(context, 'barber', (name, route) => {
    // one batch request (refactor part 9); its rows are checked in the per-service shape
    if (name === 'shop_services_configure_batch') {
      batches += 1;
      for (const i of route.request().postDataJSON().p_items) saved.push({ p_key: i.key, p_price: i.price, p_active: i.active, p_duration: i.duration });
      return route.fulfill({ json: null });
    }
    if (name === 'shop_service_configure') { saved.push(route.request().postDataJSON()); return route.fulfill({ json: null }); }
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests'] },
      shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
      shop_service_list: [svc('hair', 'قص شعر', 100, true), svc('beard', 'دقن', 50, false)],
      shop_service_costs_get: {}, shop_extras: { bundles: [], options: [] },
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const pick = page.locator('.svc-pick');
  await expect(pick).toBeVisible();
  const beard = pick.getByRole('checkbox', { name: 'دقن' });
  await expect(pick.getByRole('checkbox', { name: 'قص شعر' })).toBeChecked();
  await expect(beard).not.toBeChecked();
  await expect(pick.getByRole('button', { name: 'احفظ', exact: true })).toBeDisabled();
  await beard.check();
  await pick.getByLabel('سعر دقن').fill('60');
  await pick.getByLabel('سعر قص شعر').fill('120');
  await pick.getByRole('button', { name: /احفظ/ }).click();
  await expect(pick.getByRole('status')).toContainText('الخدمات اتحفظت.');
  expect(batches).toBe(1);
  expect(saved).toHaveLength(2);
  expect(saved).toEqual(expect.arrayContaining([
    expect.objectContaining({ p_key: 'hair', p_price: 120, p_active: true, p_duration: 30 }),
    expect.objectContaining({ p_key: 'beard', p_price: 60, p_active: true }),
  ]));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
