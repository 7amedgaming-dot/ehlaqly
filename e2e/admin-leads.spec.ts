import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Booking Rules V4 7.2: check a file of shops, add the new ones, and stop contact when the owner asks.
const id = '00000000-0000-4000-8000-0000000000a1';
const lead = { id, name: 'صالون النجوم للحلاقة الرجالي', owner: 'محمد', area: 'المعادي الجديدة شارع النصر', source: 'زيارات المعادي', phone: '+201012345678' as string | null,
  stage: 'new', shop_id: null, owner_staff: null, owner_staff_name: null, next_follow_up: null, last_note: null };
const csv = 'اسم المحل,الموبايل\nصالون النجوم,1012345678\nمحل قديم,01000000001\nمن غير رقم,\n';

for (const width of [320, 1280]) test(`leads: check a file, add the new ones, stop contact (${width}px)`, async ({ context, page }) => {
  let added = false, dnc = false;
  const imports: { p_rows: unknown[]; p_source: string; p_save: boolean }[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['shops.read', 'shops.edit'], aal_ok: true } });
    if (name === 'admin_crm_staff') return route.fulfill({ json: [{ id: '00000000-0000-4000-8000-0000000000f1', name: 'سارة' }] });
    if (name === 'admin_leads_import') {
      const args = route.request().postDataJSON(); imports.push(args); added ||= args.p_save;
      return route.fulfill({ json: { added: args.p_save ? 1 : 0, rows: [{ line: '2', result: 'new' }, { line: '3', result: 'shop' }, { line: '4', result: 'bad_phone' }] } });
    }
    if (name === 'admin_leads') return route.fulfill({ json: { counts: added ? { [dnc ? 'dnc' : 'new']: 1 } : {}, due: 0, total: added ? 1 : 0,
      items: added ? [dnc ? { ...lead, stage: 'dnc', phone: null, owner: '' } : lead] : [] } });
    if (name === 'admin_lead_notes') return route.fulfill({ json: [] });
    if (name === 'admin_do_not_contact') { dnc = route.request().postDataJSON().p_on; return route.fulfill({ json: null }); }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width, height: 900 });
  await openFixture(page, '/admin#crm?view=leads');
  await page.getByRole('button', { name: 'استورد ملف' }).click();
  const file = page.getByLabel('اختار الملف');
  await expect(file).toBeDisabled();
  await page.getByLabel('جبت الأرقام منين؟').fill('زيارات المعادي');
  await file.setInputFiles({ name: 'leads.csv', mimeType: 'text/csv', buffer: Buffer.from('﻿' + csv) });
  await expect(page.getByText('محله متسجل على احلقلي').first()).toBeVisible();
  expect(imports.map((x) => x.p_save)).toEqual([false]);   // looking at the file saves nothing
  await page.getByText('السطور اللي مش هتتضاف').click();
  await expect(page.getByText('محل قديم', { exact: false })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/leads-import-${width}.png`, fullPage: true });
  await page.getByRole('button', { name: /^ضيف . محل$/ }).click();
  await expect(page.getByText(/اتضاف . محل/)).toBeVisible();
  expect(imports[1]).toMatchObject({ p_save: true, p_source: 'زيارات المعادي', p_rows: [{ line: 2, phone: '1012345678' }, { line: 3 }, { line: 4 }] });

  await page.getByRole('button', { name: lead.name }).click();
  const panel = page.getByRole('dialog', { name: lead.name });
  await expect(panel.getByRole('link', { name: 'واتساب' })).toHaveAttribute('href', 'https://wa.me/201012345678');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/leads-panel-${width}.png` });
  await panel.getByRole('button', { name: 'طلب ما نكلموش تاني' }).click();
  await page.getByRole('button', { name: 'أيوه، وقّف التواصل' }).click();
  await expect(panel).toBeHidden();
  await page.getByRole('button', { name: lead.name }).click();
  await expect(panel.getByText('الرقم مخفي', { exact: false })).toBeVisible();
  await expect(panel.getByRole('link')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'سجّل', exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'اقفل' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/leads-list-${width}.png`, fullPage: true });
});

test('a member who only reads shops gets no leads', async ({ context, page }) => {
  const asked: string[] = [];
  await useFixture(context, 'admin', (name, route) => {
    asked.push(name);
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['shops.read'], aal_ok: true } });
    if (name === 'admin_crm') return route.fulfill({ json: { counts: {}, due: 0, items: [] } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin#crm?view=leads');
  await expect(page.getByRole('heading', { name: 'متابعة المحلات' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'محلات لسه ما سجلتش' })).toHaveCount(0);
  expect(asked).not.toContain('admin_leads');
});
