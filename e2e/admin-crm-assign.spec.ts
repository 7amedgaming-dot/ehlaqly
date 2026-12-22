import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Admin 2.0 §10: tick shops in the CRM table and give them to one team member.
const staffId = '00000000-0000-4000-8000-0000000000f1';
const row = (n: number, name: string) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, name, area: 'المعادي', owner: 'محمد', phone: '01000000001', stage: 'trial',
  priority: 'normal', owner_staff: null as string | null, owner_staff_name: null as string | null, next_follow_up: null, lost_reason: null, last_note: null });

for (const canEdit of [true, false]) test(`CRM table: ${canEdit ? 'assigns the ticked shops that are on screen' : 'a read-only member has no ticks'}`, async ({ context, page }) => {
  const rows = [row(1, 'صالون أ'), row(2, 'صالون ب'), row(3, 'صالون ج')];
  const sent: { p_shops: string[]; p_owner: string | null }[] = [];
  let refuse = true;
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['shops.read', ...(canEdit ? ['shops.edit'] : [])], aal_ok: true } });
    if (name === 'admin_crm_staff') return route.fulfill({ json: [{ id: staffId, name: 'سارة' }] });
    if (name === 'admin_crm') {
      const q = route.request().postDataJSON().p_q as string | null;
      return route.fulfill({ json: { counts: { trial: 3 }, due: 0, items: rows.filter((r) => !q || r.name.includes(q)) } });
    }
    if (name === 'admin_crm_assign') {
      if (refuse) { refuse = false; return route.fulfill({ status: 400, json: { code: 'P0001', message: 'مش مسموح.' } }); }
      const args = route.request().postDataJSON(); sent.push(args);
      for (const r of rows) if (args.p_shops.includes(r.id)) { r.owner_staff = args.p_owner; r.owner_staff_name = 'سارة'; }
      return route.fulfill({ json: args.p_shops.length });
    }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await openFixture(page, '/admin#crm');
  await page.getByRole('tab', { name: 'جدول' }).click();
  await expect(page.getByRole('button', { name: 'صالون ج' })).toBeVisible();
  if (!canEdit) { await expect(page.getByRole('checkbox')).toHaveCount(0); return; }

  await page.getByRole('checkbox', { name: 'اختار كل المحلات اللي ظاهرة' }).check();
  await page.getByRole('checkbox', { name: 'اختار صالون ج' }).uncheck();
  await expect(page.getByRole('dialog')).toHaveCount(0); // a tick does not open the shop
  const bar = page.getByRole('group', { name: 'تعيين مسؤول' });
  await expect(bar).toContainText('٢ محل مختار');
  await expect(bar.getByRole('button', { name: 'عيّن المسؤول' })).toBeDisabled();
  // «صالون ب» is ticked, then hidden by the search: it must not be sent.
  await page.getByRole('searchbox', { name: 'دوّر باسم المحل أو صاحبه' }).fill('صالون أ');
  await expect(bar).toContainText('١ محل مختار');
  await bar.getByRole('combobox', { name: 'المسؤول الجديد' }).selectOption({ label: 'سارة' });
  await bar.getByRole('button', { name: 'عيّن المسؤول' }).click();
  await expect(page.getByText('مش مسموح.')).toBeVisible();
  await expect(bar).toContainText('١ محل مختار'); // a refusal keeps the choice
  await bar.getByRole('button', { name: 'عيّن المسؤول' }).click();
  await expect(page.getByText('اتحدّث المسؤول لـ١ محل.')).toBeVisible();
  await expect(bar).toHaveCount(0);
  expect(sent).toEqual([{ p_shops: [rows[0].id], p_owner: staffId }]);
  await expect(page.getByRole('row', { name: /صالون أ/ })).toContainText('سارة');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
