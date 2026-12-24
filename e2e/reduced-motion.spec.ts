import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { ID, openFixture, useFixture } from './fixtures';

/** L05-17: a device or an account that asks for less motion gets none, from the first frame. */
const moves = (page: Page) => page.evaluate(async () => {
  const seen = new Set<string>();
  for (let i = 0; i < 15; i += 1) {
    for (const a of document.getAnimations()) {
      const e = a.effect as KeyframeEffect | null;
      seen.add(`${e?.target?.getAttribute('class') ?? e?.target?.tagName}${e?.pseudoElement ?? ''} ${(a as CSSAnimation).animationName ?? 'transition or script'}`);
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return [...seen];
});
const less = (context: BrowserContext) => context.addInitScript(() => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ motion: 'reduce' })));

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

for (const by of ['device', 'app setting'] as const) {
  test.describe(`less motion from the ${by}`, () => {
    test.use({ contextOptions: { reducedMotion: by === 'device' ? 'reduce' : 'no-preference' } });
    test.beforeEach(async ({ context }) => { if (by === 'app setting') await less(context); });

    for (const path of ['/', '/login', '/app', '/explore', '/barbers']) {
      test(`${path} does not move`, async ({ page }) => {
        await page.goto(path);
        expect(await moves(page)).toEqual([]);
      });
    }

    test('the barber desk does not move, also when the tab changes', async ({ context, page }) => {
      await useFixture(context, 'barber', (name, route) => {
        const replies: Record<string, unknown> = {
          my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
            plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
          shop_entitlements: { features: ['pos', 'queue', 'requests'] }, shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
          shop_state: { chairs: [], queue: [] }, shop_requests: [], shop_accepted: [], shop_dashboard: { bookings: 1, served: 0, sales: { total: 0 } },
          shop_home_status: null, shop_setup_get: null, shop_approval_info: null,
        };
        return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
      });
      await openFixture(page, '/barber');
      await page.locator('.desk-nav > button:visible').nth(1).click();
      expect(await moves(page)).toEqual([]);
      await expect(page.locator('.desk-nav')).toBeVisible();   // the desk itself, not the error screen
    });

    test('the admin dashboard does not move', async ({ context, page }) => {
      await useFixture(context, 'admin', (name, route) => (Object.hasOwn(adminReplies, name) ? route.fulfill({ json: adminReplies[name] }) : undefined));
      await openFixture(page, '/admin');
      expect(await moves(page)).toEqual([]);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    });
  });
}

test.describe('scrolling started by a button', () => {
  test.use({ viewport: { width: 1366, height: 800 }, hasTouch: false, isMobile: false });
  for (const [by, how] of [['device', 'auto'], ['app setting', 'auto'], ['nobody', 'smooth']] as const) {
    test(`less motion asked by ${by}: ${how}`, async ({ context, page }) => {
      if (by === 'app setting') await less(context);
      if (by === 'device') await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/app');
      await page.evaluate(() => { Element.prototype.scrollIntoView = (o) => { document.documentElement.dataset.scrolled = (o as ScrollIntoViewOptions).behavior; }; });
      await page.getByRole('button', { name: 'ثبّت احلقلي على الكمبيوتر' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-scrolled', how);
    });
  }
});

test('without the request the page still moves', async ({ page }) => {
  await page.goto('/');
  expect((await moves(page)).join()).toContain('step-strip');
});
