import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Admin 4.0, 4.5أ: every score says what it lost points for, and weights that do not add up to 100 cannot be saved.
const weights = { activity: 20, regular: 15, reply: 15, profile: 15, volume: 10, rating: 10, plan: 10, complaints: 5 };
const shop = (n: number, name: string, score: number | null, band: string, reasons: object[] = []) =>
  ({ id: `00000000-0000-4000-8000-0000000045a${n}`, name, area: 'الهرم', score, band, reasons, staff: n === 1 ? 'سارة' : null, next: n === 1 ? '2026-12-28' : null });
const items = [shop(1, 'صالون الأناقة والجمال للرجال والأطفال في شارع الهرم', 31, 'risk', [{ key: 'activity', n: null, lost: 22 }, { key: 'plan_grace', n: null, lost: 8 }, { key: 'photos', n: null, lost: 6 }]),
  shop(2, 'صالون النور', 88, 'great', [{ key: 'reply', n: 3, lost: 5 }]), shop(3, 'صالون جديد', null, 'new')];

for (const width of [320, 1280]) test(`shop health: reasons, filter and weights (${width}px)`, async ({ context, page }) => {
  let saved = weights;
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['shops.read', 'platform'], aal_ok: true } });
    if (name === 'admin_crm') return route.fulfill({ json: { counts: {}, due: 0, items: [] } });
    if (name === 'admin_shop_health') return route.fulfill({ json: { weights: saved, can_edit: true, items } });
    if (name === 'admin_shop_health_save') { saved = route.request().postDataJSON().p_weights; return route.fulfill({ status: 204 }); }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width, height: 900 });
  await openFixture(page, '/admin#crm');
  await page.getByRole('link', { name: 'صحة المحلات' }).click();
  const list = page.getByRole('region', { name: 'صحة المحلات' });
  await expect(list.getByRole('article')).toHaveCount(3);
  await expect(list.getByRole('article').first()).toContainText('مفيش حجز ولا فاتورة من 30 يوم: ناقص ٢٢');
  await expect(list.getByRole('article').first()).toContainText('٣١ من 100');
  await expect(list.getByRole('article').last()).not.toContainText('من 100');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.waitForTimeout(1000).then(() => page.screenshot({ path: `${process.env.SHOTS}/health-${width}.png`, fullPage: true }));
  await list.getByRole('button', { name: /^نشط وممتاز/ }).click();
  await expect(list.getByRole('article')).toHaveCount(1);

  const box = page.getByRole('region', { name: 'أوزان التقييم' }), save = box.getByRole('button', { name: 'احفظ', exact: true });
  await expect(save).toHaveCount(0);
  await box.getByLabel('الرد على طلبات الحجز').fill('20');
  await expect(save).toBeDisabled();
  await box.getByLabel('الشكاوى').fill('0');
  await save.click();
  await expect(box).toContainText('اتحفظ.');
  expect(saved).toEqual({ ...weights, reply: 20, complaints: 0 });
});
