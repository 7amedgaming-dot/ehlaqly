import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture as fixture } from './fixtures';

/** Review 2026-12-14: desk labels kept in data arrays skipped t(), and the drinks header pushed a 320 px screen sideways. */
async function openDesk(context: import('@playwright/test').BrowserContext, page: import('@playwright/test').Page, tab: string, lang: 'ar' | 'en', mode = 'system') {
  await fixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode, plan_name: 'pro', used: 1, limit: 100 }],
      shop_entitlements: { features: ['queue', 'requests', 'pos', 'stock', 'stats'] },
      shop_my_access: { role: 'owner', perms: ['queue', 'pos'] },
      shop_state: { chairs: [{ id: 'free', position: 0, barber: 'أحمد', status: 'free' }], queue: [] },
      shop_desk_info: { name: 'صالون الاختبار', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [], shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await context.addInitScript(({ id, tab, lang }) => {
    localStorage.setItem(`ehlaqly:desk-tab:${id}`, tab);
    localStorage.setItem('ehlaqly:prefs', JSON.stringify({ lang }));
  }, { id: ID, tab, lang });
  await page.setViewportSize({ width: 320, height: 800 });
  await openFixture(page, '/barber');
}

for (const lang of ['ar', 'en'] as const) {
  test(`drinks header fits 320 px (${lang})`, async ({ context, page }) => {
    await openDesk(context, page, 'drinks', lang);
    await expect(page.getByRole('button', { name: lang === 'en' ? 'New drink' : 'مشروب جديد' }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

test('quick sale tabs are translated in English', async ({ context, page }) => {
  await openDesk(context, page, 'pos', 'en');
  for (const name of ['Services', 'Products', 'Drinks']) await expect(page.getByRole('tab', { name: new RegExp(name) })).toBeVisible();
});

test('simple-mode stats headings are translated in English', async ({ context, page }) => {
  await openDesk(context, page, 'stats', 'en', 'simple');
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'This month' })).toBeVisible();
});
