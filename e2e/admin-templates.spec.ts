import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Admin 2.0 §10 / §21: the team edits the WhatsApp templates and the ready replies from the screen.
const screens = [
  { tab: 'crm', perm: 'shops.edit', button: 'عدّل رسايل واتساب', read: 'admin_crm_templates', save: 'admin_crm_templates_save', arg: 'p_templates' },
  { tab: 'help', perm: 'support.tickets', button: 'عدّل الردود الجاهزة', read: 'admin_support_canned', save: 'admin_support_canned_save', arg: 'p_items' },
];
for (const s of screens) test(`${s.tab} templates: edit, add, delete, save once; unsaved edits ask first`, async ({ context, page }) => {
  const saved: Record<string, unknown>[] = [];
  let refuse = true;
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['shops.read', s.perm], aal_ok: true } });
    if (name === s.read) return route.fulfill({ json: [{ key: 'a', title: 'ترحيب', text: 'أهلًا يا {name}' }, { key: 'b', title: 'قديمة', text: 'رسالة قديمة' }] });
    if (name === s.save) {
      if (refuse) { refuse = false; return route.fulfill({ status: 400, json: { code: 'P0001', message: 'النص قصير.' } }); }
      saved.push(route.request().postDataJSON());
      return route.fulfill({ json: null });
    }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await openFixture(page, `/admin#${s.tab}`);
  await page.getByRole('button', { name: s.button }).click();
  const drawer = page.getByRole('dialog');
  const save = drawer.getByRole('button', { name: 'احفظ', exact: true });
  await expect(save).toBeDisabled();
  await drawer.getByRole('group', { name: 'ترحيب' }).getByLabel('نص الرسالة').fill('  نورت يا {name}  ');
  await drawer.getByRole('button', { name: 'امسح «قديمة»' }).click();
  await expect(drawer.getByRole('button', { name: 'امسح «ترحيب»' })).toBeDisabled();
  await drawer.getByRole('button', { name: 'ضيف رسالة' }).click();
  await drawer.getByLabel('اسم الرسالة').last().fill('جديدة');
  await drawer.getByLabel('نص الرسالة').last().fill('نص الرسالة الجديدة');

  // Escape asks first; a second Escape closes only the question and keeps the edits.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(drawer.getByLabel('اسم الرسالة').last()).toHaveValue('جديدة');

  await save.click();
  await expect(drawer.getByRole('alert')).toHaveText('النص قصير.');
  await expect(drawer.getByLabel('اسم الرسالة').last()).toHaveValue('جديدة');
  await save.click();
  await expect(drawer.getByRole('status')).toHaveText('اتحفظ.');
  expect(saved).toEqual([{ [s.arg]: [{ key: 'a', title: 'ترحيب', text: 'نورت يا {name}' },
    { key: expect.stringMatching(/^.{8}$/), title: 'جديدة', text: 'نص الرسالة الجديدة' }] }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
});

test('read-only staff do not see the WhatsApp template editor', async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['shops.read'], aal_ok: true } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin#crm');
  await expect(page.getByRole('button', { name: 'لوحة', exact: true }).or(page.getByRole('tab', { name: 'لوحة', exact: true }))).toBeVisible();
  await expect(page.getByRole('button', { name: 'عدّل رسايل واتساب' })).toHaveCount(0);
});
