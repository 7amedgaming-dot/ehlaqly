import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Booking Rules V4 2.6: nothing is saved before the admin has seen who the new numbers reach.
const rules = { quiet_warn: 7, quiet_freeze: 14, window: 7, min_requests: 10, reply_warn: 40, reply_freeze: 60, new_days: 7 };
const id = '00000000-0000-4000-8000-0000000000e1';
const quiet = { shop_id: id, shop: 'صالون الأناقة والجمال للرجال والأطفال', kind: 'quiet', freeze: false, days: 9, last_day: '2026-12-14' };
const reply = { shop_id: id, shop: quiet.shop, kind: 'reply', freeze: true, asked: 20, missed: 13, pct: 65 };
const data = { rules, since: '2026-12-23', can_edit: true, can_exempt: true, items: [quiet], log: [{ ...reply, id: 1, started_at: '2026-12-20T03:11:00Z', ended_at: null }],
  exempt: [{ shop_id: '00000000-0000-4000-8000-0000000000e2', shop: 'محل في إجازة', reason: 'إجازة متفق عليها', by: 'سارة', at: '2026-12-21T10:00:00Z' }] };

for (const width of [320, 1280]) test(`shop rules: preview, then save (${width}px)`, async ({ context, page }) => {
  const saved: unknown[] = [], exempted: unknown[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['shops.read', 'shops.edit', 'platform'], aal_ok: true } });
    if (name === 'admin_crm') return route.fulfill({ json: { counts: {}, due: 0, items: [] } });
    if (name === 'admin_shop_rules') return route.fulfill({ json: route.request().postDataJSON()?.p_rules ? { ...data, items: [reply, quiet] } : data });
    if (name === 'admin_shop_rules_save') { saved.push(route.request().postDataJSON().p_rules); return route.fulfill({ status: 204 }); }
    if (name === 'admin_shop_rule_exempt') { exempted.push(route.request().postDataJSON()); return route.fulfill({ status: 204 }); }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width, height: 900 });
  await openFixture(page, '/admin#crm');
  await page.getByRole('link', { name: 'قواعد المحلات' }).click();
  const hits = page.getByRole('region', { name: 'محلات وصلت الحد' });
  await expect(hits.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'سجل المخالفات' })).toContainText('لسه مستمرة');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.waitForTimeout(1000).then(() => page.screenshot({ path: `${process.env.SHOTS}/rules-${width}.png`, fullPage: true }));

  await page.getByLabel('أقل عدد طلبات عشان نحكم').fill('5');
  const save = page.getByRole('button', { name: 'احفظ', exact: true });
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: 'شوف مين هيتأثر' }).click();
  await expect(hits.getByRole('article')).toHaveCount(2);
  await expect(hits.getByRole('button', { name: 'استثني المحل' })).toHaveCount(0);
  await save.click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'احفظ', exact: true }).click();
  await expect.poll(() => saved).toEqual([{ ...rules, min_requests: 5 }]);

  await page.getByRole('button', { name: 'رجّعه للحساب' }).click();
  await expect.poll(() => exempted).toEqual([{ p_shop: data.exempt[0].shop_id }]);
});

// AC-05 and AC-06: the switch says who is reached before it is turned on, and a frozen shop is brought back with a reason.
for (const width of [320, 1280]) test(`shop rules: turn on, then bring a frozen shop back (${width}px)`, async ({ context, page }) => {
  let on = false;
  const lifted: unknown[] = [];
  const frozen = { ...reply, at: '2026-12-22T03:11:00Z', appeal: 'النت كان فاصل يومين في المحل كله', times: 2 };
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['shops.read', 'shops.edit', 'platform'], aal_ok: true } });
    if (name === 'admin_crm') return route.fulfill({ json: { counts: {}, due: 0, items: [] } });
    if (name === 'admin_shop_rules') return route.fulfill({ json: { ...data, on, frozen: on && !lifted.length ? [frozen] : [] } });
    if (name === 'admin_shop_rules_switch') { on = route.request().postDataJSON().p_on; return route.fulfill({ status: 204 }); }
    if (name === 'admin_shop_freeze_lift') { lifted.push(route.request().postDataJSON()); return route.fulfill({ status: 204 }); }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width, height: 900 });
  await openFixture(page, '/admin#crm');
  await page.getByRole('link', { name: 'قواعد المحلات' }).click();
  await expect(page.getByText('مراقبة بس')).toBeVisible();
  await page.getByRole('button', { name: 'شغّل الإنذار والتجميد' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('١ وصلوا حد التنبيه');
  expect(on).toBe(false);
  await page.getByRole('alertdialog').getByRole('button', { name: 'شغّلها' }).click();
  const list = page.getByRole('region', { name: 'محلات متجمدة' });
  await expect(list).toContainText('النت كان فاصل');
  await expect(page.getByRole('button', { name: 'اقفل الإنذار والتجميد' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.waitForTimeout(1000).then(() => page.screenshot({ path: `${process.env.SHOTS}/frozen-${width}.png`, fullPage: true }));
  await list.getByRole('button', { name: 'رجّعه', exact: true }).click();
  const ask = page.getByRole('alertdialog');
  await ask.getByRole('textbox').fill('النت كان فاصل فعلا');
  await ask.getByRole('button', { name: 'رجّعه', exact: true }).click();
  await expect.poll(() => lifted).toEqual([{ p_shop: id, p_reason: 'النت كان فاصل فعلا', p_exempt: false }]);
  await expect(list).toHaveCount(0);
});
