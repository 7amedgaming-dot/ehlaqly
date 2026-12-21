import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { join } from 'node:path';
import { ID, openFixture, useFixture as setupFixture } from './fixtures';

const plans = { start: 3, pro: 2, chain: 1, system: 2 } as const;

async function barberFixture(context: BrowserContext, plan: keyof typeof plans, owner = true) {
  const features = plan === 'start' ? ['requests', 'stats']
    : plan === 'system' ? ['pos', 'accounts', 'stock'] : ['requests', 'queue', 'pos', 'accounts', 'stock'];
  await setupFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner,
        state: 'active', plan, tier: plans[plan], mode: plan === 'start' ? 'simple' : 'system', plan_name: plan, used: 1, limit: 100 }],
      shop_desk_info: { name: 'صالون الاختبار', services: [], barbers: [], photos: [] },
      shop_entitlements: { features },
      shop_my_access: { role: owner ? 'owner' : 'barber', perms: owner ? ['pos', 'queue'] : ['requests'] },
      shop_state: { chairs: [], queue: [] },
      shop_dashboard: null,
      shop_team: { members: [] }, shop_setup_get: null, shop_approval_info: null, shop_home_status: null, shop_home_numbers: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
}

async function screenshot(page: Page, filename: string) {
  const dir = process.env.EHLAQLY_ACCOUNT_SCREENSHOTS;
  if (!dir) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(dir, filename), fullPage: true, animations: 'disabled' });
}

test('customer account groups existing links and opens the right settings section', async ({ context, page }) => {
  await setupFixture(context, 'customer');
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixture(page, '/account');
  await expect(page.getByText('بياناتي الشخصية', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'الأجهزة المسجلة' })).toHaveAttribute('href', '/account/devices');
  await expect(page.getByRole('link', { name: 'عن احلقلي' })).toHaveAttribute('href', '/about');
  await expect(page.getByText(/إصدار الويب [0-9]/)).toBeVisible();
  await expect(page.getByText(/التسويق|وثّق وروّج/)).toHaveCount(0);

  await page.getByText('الخصوصية والأمان', { exact: true }).click();
  await expect(page.getByRole('link', { name: 'سياسة الخصوصية' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'مسح الحساب' })).toBeVisible();

  await page.getByRole('link', { name: 'اللغة', exact: true }).click();
  await expect(page).toHaveURL(/\/settings#s-lang$/);
  await expect(page.locator('#s-lang')).toBeInViewport();
});

for (const plan of ['start', 'pro', 'chain', 'system'] as const) {
  test(`barber ${plan} sees account tools through the existing More button`, async ({ context, page }) => {
    await barberFixture(context, plan);
    await page.setViewportSize({ width: 390, height: 844 });
    await openFixture(page, '/barber');
    const nav = page.getByRole('navigation', { name: 'أقسام المحل' });
    const buttons = nav.getByRole('button');
    const more = nav.getByRole('button', { name: 'المزيد', exact: true });
    await expect(more).toBeVisible();
    await more.click();

    const account = page.getByRole('region', { name: 'حسابي' });
    await expect(account.getByRole('button', { name: 'بياناتي الشخصية' })).toBeVisible();
    await expect(account.getByRole('button', { name: 'بيانات المحل' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'الاشتراك', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'الإشعارات' })).toHaveAttribute('href', '/settings#s-notify');
    await expect(page.getByRole('button', { name: 'تسجيل الخروج' })).toBeVisible();
    await expect(buttons).toHaveCount(plan === 'start' || plan === 'system' ? 3 : 5);

    await account.getByText('الأجهزة المسجلة', { exact: true }).click();
    await expect(page.getByText('الأجهزة اللي داخلة على حسابك')).toBeVisible();
    await account.getByRole('button', { name: 'بياناتي الشخصية' }).click();
    await expect(page.locator('#setup-profile')).toBeVisible();
  });
}

test('barber can open About and return to the shop desk', async ({ context, page }) => {
  await barberFixture(context, 'pro');
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixture(page, '/barber');
  await page.getByRole('button', { name: 'المزيد', exact: true }).click();
  await page.getByRole('link', { name: 'عن احلقلي', exact: true }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('heading', { name: 'عن احلقلي', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'رجوع', exact: true }).click();
  await expect(page).toHaveURL(/\/barber$/);
});

test('non-owner account keeps personal tools without the owner subscription or share controls', async ({ context, page }) => {
  await barberFixture(context, 'pro', false);
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixture(page, '/barber');
  await page.getByRole('button', { name: 'المزيد', exact: true }).click();
  await expect(page.getByText('الأجهزة المسجلة', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'الاشتراك', exact: true })).toHaveCount(0);
  await expect(page.getByText('مشاركة المحل', { exact: true })).toHaveCount(0);
});

const displayModes = [
  { lang: 'ar', theme: 'light', direction: 'rtl', privacy: 'الخصوصية والأمان', about: 'عن احلقلي' },
  { lang: 'en', theme: 'dark', direction: 'ltr', privacy: 'Privacy and security', about: 'About Ehlaqly' },
] as const;

for (const role of ['customer', 'barber'] as const) {
  for (const { lang, theme, direction, privacy, about } of displayModes) {
    test(`${role} account fits all requested widths in ${lang} ${theme} mode`, async ({ context, page }) => {
      await context.addInitScript((prefs) => localStorage.setItem('ehlaqly:prefs', JSON.stringify(prefs)), { lang, theme });
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setViewportSize({ width: 390, height: 844 });
      if (role === 'customer') await setupFixture(context, 'customer');
      else await barberFixture(context, 'pro');
      await openFixture(page, role === 'customer' ? '/account' : '/barber');
      if (role === 'barber') await page.locator('.desk-nav .more-btn').click();
      await expect(page.locator('html')).toHaveAttribute('dir', direction);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByText(privacy, { exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: about, exact: true })).toBeVisible();
      await screenshot(page, `${role}-after-${lang}-${theme}.png`);
      for (const width of [320, 360, 390, 430, 768, 1024, 1366, 1920]) {
        await page.setViewportSize({ width, height: 844 });
        const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
        expect(fits, `${role} at ${width}px`).toBe(true);
      }
      expect(errors).toEqual([]);
    });
  }
}

test('Glass is the light default, saved separately from night mode and reversible from My Account', async ({ page, context }) => {
  await setupFixture(context, 'customer');
  await page.setViewportSize({ width: 375, height: 812 });
  await openFixture(page, '/account');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-style', 'glass');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.getByRole('link', { name: 'المظهر', exact: true }).click();
  const glass = page.getByRole('button', { name: /Liquid Glass/ });
  await expect(glass).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.look-picker').getByRole('button', { name: 'احترافي', exact: true }).click();
  await expect(html).toHaveAttribute('data-style', 'pro');
  await glass.click();
  await expect(html).toHaveAttribute('data-style', 'glass');
  await expect(html).toHaveAttribute('data-theme', 'light');
  const save = page.waitForRequest(req => req.url().endsWith('/rpc/settings_save') &&
    req.method() === 'POST' && req.postDataJSON()?.p_prefs?.theme === 'dark');
  await page.locator('#s-look').locator('..').getByRole('button', { name: 'غامق', exact: true }).click();
  expect((await save).postDataJSON().p_prefs.style).toBe('glass');
  await page.reload();
  await expect(glass).toHaveAttribute('aria-pressed', 'true');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  const nav = page.locator('.c-top .bottom-nav');
  await expect(nav).toHaveCSS('--tab-index', '2');
  await expect(page.locator('.look-picker')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.locator('.c-top .glass-fold').click();
  await expect(page.locator('.c-app')).toHaveAttribute('data-compact-nav', 'true');
  await page.locator('.look-picker').getByRole('button', { name: 'احترافي', exact: true }).click();
  await expect(html).toHaveAttribute('data-style', 'pro');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.glass-fold')).toHaveCount(0);
});

test('barber More shares the glass picker without changing the shop navigation', async ({ page, context }) => {
  await barberFixture(context, 'pro');
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixture(page, '/barber');
  await page.locator('.desk-nav .more-btn').click();
  await page.getByRole('link', { name: 'المظهر', exact: true }).click();
  await page.getByRole('button', { name: /Liquid Glass/ }).click();
  await openFixture(page, '/barber');
  const nav = page.locator('.desk-nav');
  await expect(nav).toHaveCSS('--tab-count', '5');
  await expect(nav.getByRole('button')).toHaveCount(5);
  await expect(nav.locator('.main')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 850 });
  await nav.locator('.glass-fold').click();
  await expect(nav).toHaveAttribute('data-compact-nav', 'true');
});
