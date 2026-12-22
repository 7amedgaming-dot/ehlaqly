import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

test('a platform operator can preview both languages, schedule for one group and cancel', async ({ context, page }) => {
  const template = { id: ID, name: 'القالب التجريبي', title_ar: 'تنبيه جديد', title_en: 'New announcement',
    body_ar: 'تفاصيل الإشعار', body_en: 'Announcement details' };
  let scheduled: { id: string; audience: string; scheduled_at: string; cancelled_at: string | null } | null = null;
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['platform'], aal_ok: true } });
    if (name === 'admin_platform_notices') return route.fulfill({ json: {
      templates: [template],
      schedule: [{ id: '00000000-0000-4000-8000-000000000091', audience: 'everyone', scheduled_at: '2026-12-20T10:00:00Z', cancelled_at: null,
        dispatched_at: '2026-12-20T10:01:00Z', processing: true, queued: 1300, title_ar: 'إعلان قديم', title_en: 'Old news',
        delivery: { reached: 1200, no_device: 90, failed: 7, waiting: 3 } }, ...(scheduled ? [{ ...scheduled, ...{ title_ar: template.title_ar, title_en: template.title_en }, queued: 0, delivery: null }] : [])],
    } });
    if (name === 'admin_notice_schedule') {
      const args = route.request().postDataJSON();
      expect(args.p_template).toBe(ID);
      scheduled = { id: args.p_id, audience: args.p_audience, scheduled_at: args.p_at, cancelled_at: null };
      return route.fulfill({ json: scheduled.id });
    }
    if (name === 'admin_notice_cancel' && scheduled) {
      expect(route.request().postDataJSON().p_id).toBe(scheduled.id);
      scheduled.cancelled_at = new Date().toISOString();
      return route.fulfill({ json: null });
    }
  });
  await page.setViewportSize({ width: 390, height: 850 });
  await openFixture(page, '/admin#notices');
  const old = page.getByRole('listitem').filter({ hasText: 'إعلان قديم' });
  await expect(old).toContainText('وصل لجهاز: ١٬٢٠٠ · من غير جهاز مسجّل: ٩٠ · فشل: ٧ · مستني: ٣');
  await expect.poll(() => old.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole('combobox', { name: 'قالب الإشعار', exact: true }).selectOption(ID);
  await expect(page.getByText(template.title_ar, { exact: true })).toBeVisible();
  await expect(page.getByText(template.title_en, { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'مجموعة المستلمين' }).selectOption('barbers');
  const nextYear = new Date().getFullYear() + 1;
  await page.getByLabel('ميعاد الإرسال بتوقيت الجهاز').fill(`${nextYear}-01-20T10:00`);
  await page.getByRole('button', { name: 'جدول الإشعار', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'جدول الإشعار', exact: true }).click();
  await expect(page.getByText('الإشعار اتجدول.', { exact: true })).toBeVisible();
  expect(scheduled).toMatchObject({ audience: 'barbers' });
  await expect(page.getByText(/وصل لجهاز/)).toHaveCount(1);   // the new notice has no numbers yet
  await page.getByRole('button', { name: 'الغي الجدولة' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'الغي الجدولة', exact: true }).click();
  await expect(page.getByText('الإشعار اتلغى.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'الغي الجدولة' })).toHaveCount(0);
});
