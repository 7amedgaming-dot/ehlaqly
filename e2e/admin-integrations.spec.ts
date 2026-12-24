import { expect, test } from '@playwright/test';
import { integrations } from './admin-fixtures';
import { openFixture, useFixture } from './fixtures';

// Admin 4.0 4.4أ: real states only. A late run warns, a read that failed is «غير متاح», and a key is not «connected».
const me = (perms: string[]) => ({ role: 'admin', perms, aal_ok: true });

test('admin integrations name what is late, stopped or not linked', async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => { if (name === 'platform_me') return route.fulfill({ json: me(['platform']) }); });
  await context.route('**/api/admin/integrations', (route) => route.fulfill({ json: integrations }));
  await page.setViewportSize({ width: 375, height: 900 });
  await openFixture(page, '/admin#integrations');
  const row = (key: string) => page.locator(`[data-status="${key}"]`);
  await expect(row('site')).toContainText('f782500b');
  await expect(row('site')).toContainText('٣ تعديل مدموج ولسه ما اتنشرش');
  await expect(row('uptime')).toContainText('نجح');
  await expect(row('uptime')).not.toHaveAttribute('data-warn');
  await expect(row('backup')).toContainText('متأخر');
  await expect(row('backup')).toHaveAttribute('data-warn', 'true');
  await expect(row('ci')).toContainText('ما نجحش');
  await expect(row('size')).toContainText('٦٣ ميجا');
  await expect(row('jobs')).toContainText('١ محتاجة مراجعة');
  await expect(page.locator('[data-job]')).toHaveCount(1);
  await expect(page.locator('[data-job="ehlaqly-housekeeping"]')).toContainText('فشلت ٢ مرة آخر 24 ساعة');
  await expect(row('الإيميل')).toContainText('المفتاح موجود');
  await expect(row('Sentry')).toContainText('مش متوصل');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/integrations.png`, fullPage: true });
});

test('admin integrations say unavailable, and are closed without the permission', async ({ context, page }) => {
  let perms = ['platform'], answer: object | null = null;
  await useFixture(context, 'admin', (name, route) => { if (name === 'platform_me') return route.fulfill({ json: me(perms) }); });
  await context.route('**/api/admin/integrations', (route) => (answer ? route.fulfill({ json: answer }) : route.fulfill({ status: 503, json: { error: 'x' } })));
  await openFixture(page, '/admin#integrations');
  await expect(page.getByRole('region', { name: 'التكاملات' })).toContainText('الأرقام مش متاحة دلوقتي.');
  answer = { ...integrations, db: { ...integrations.db, jobs: null }, github: { ci: null, uptime: null, backup: null, open_prs: null }, site: { sha: null, behind: null } };
  await page.getByRole('button', { name: 'جرّب تاني' }).click();
  for (const key of ['site', 'uptime', 'backup', 'ci', 'prs', 'jobs']) await expect(page.locator(`[data-status="${key}"]`)).toContainText('غير متاح');
  await expect(page.getByText('ماقدرناش نقرا GitHub دلوقتي.')).toBeVisible();
  perms = ['stats'];
  await page.reload();
  await expect(page.locator('.admin-tabs [aria-current="page"]')).toHaveCount(1);
  await expect(page.locator('.admin-tabs').getByRole('button', { name: 'التكاملات' })).toHaveCount(0);
  await expect(page.locator('[data-status]')).toHaveCount(0);
});
