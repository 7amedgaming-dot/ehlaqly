import { expect, test, type Page } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

// iPhone-size checks of the glass look and its motion; also run in WebKit, the iPhone's engine (playwright.webkit.config.ts).
test.use({ viewport: { width: 390, height: 844 } });

/**
 * Runs `go` and returns the side the new content came from, in pixels, once it has landed.
 * Reads the slide the page asked for, not its frames: a slow CI machine draws too few of them to measure.
 */
async function slide(page: Page, box: string, go: () => Promise<void>) {
  await page.evaluate((sel) => {
    const w = window as unknown as { slides: string[]; animate?: typeof Element.prototype.animate };
    w.slides = [];
    const animate = (w.animate ??= Element.prototype.animate);
    Element.prototype.animate = function (...args) {
      if (this.parentElement === document.querySelector(sel)) w.slides.push(String((args[0] as Keyframe[])[0].transform));
      return animate.apply(this, args);
    };
  }, box);
  await go();
  const slides = () => page.evaluate(() => (window as unknown as { slides: string[] }).slides);
  await expect.poll(async () => (await slides()).length, { message: 'the content never moved' }).toBeGreaterThan(0);
  // landed: nothing is left shifted or faded
  await expect.poll(() => page.evaluate((sel) => [...document.querySelector(sel)!.children]
    .filter((el) => el.getAnimations().some((x) => !('transitionProperty' in x) && !('animationName' in x))).length, box)).toBe(0);
  return Number(/translateX\((-?\d+)px\)/.exec((await slides())[0])?.[1]);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** The floating bar must stay on the screen: a transform or blur on its parent would drag it away. */
const barOnScreen = async (page: Page, bar: string) => {
  const b = (await page.locator(bar).boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(845);
  expect(b.y).toBeGreaterThan(600);
};

test('customer pages slide forward from one side and back from the other', async ({ context, page }) => {
  await useFixture(context, 'customer');
  await openFixture(page, '/bookings');
  await expect(page.locator('html')).toHaveAttribute('data-style', 'glass');
  const nav = page.locator('.bottom-nav a');
  const forward = await slide(page, '#main', async () => { await nav.nth(2).click(); await page.waitForURL('**/account'); });
  expect(forward).toBeLessThan(-10); // Arabic: the next page comes from the left
  await barOnScreen(page, '.bottom-nav');
  const back = await slide(page, '#main', async () => { await nav.nth(1).click(); await page.waitForURL('**/bookings'); });
  expect(back).toBeGreaterThan(10);
  expect(await overflow(page)).toBeLessThanOrEqual(1);
});

test('the highlight sits exactly on the chosen setting', async ({ context, page }) => {
  await useFixture(context, 'customer');
  await openFixture(page, '/settings');
  const box = page.locator('.set-opts').first();
  await box.getByRole('button', { name: 'غامق' }).click();
  await page.waitForTimeout(700);
  const gap = await box.evaluate((el) => {
    if (!CSS.supports('anchor-scope: all')) return null; // older engines paint the button itself
    const on = el.querySelector<HTMLElement>('[aria-pressed="true"]')!;
    const s = getComputedStyle(el, '::before');
    return Math.max(Math.abs(parseFloat(s.left) - on.offsetLeft), Math.abs(parseFloat(s.width) - on.offsetWidth));
  });
  if (gap === null) await expect(box.locator('[aria-pressed="true"]')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  else expect(gap).toBeLessThanOrEqual(2);
});

test('barber sections slide, fit the screen and keep the bar in place', async ({ context, page }) => {
  const replies: Record<string, unknown> = {
    my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active', plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 100 }],
    shop_entitlements: { features: ['queue', 'requests', 'pos'] },
    shop_my_access: { role: 'owner', perms: ['queue', 'pos', 'requests'] },
    shop_state: { chairs: [{ id: 'free', position: 0, barber: 'أحمد', status: 'free' }], queue: [] },
    shop_desk_info: { name: 'صالون الاختبار', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
    shop_requests: [], shop_accepted: [], shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
    shop_dashboard: { day: '2026-12-22', sales: { invoices: 0, total: 0 }, bookings: 0, served: 0, waiting: 0, requests: 0, free_slots: 0, next_free: null, upcoming: [], low_stock: [] },
    shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null, shop_team: { members: [], branches: [] },
  };
  await context.addInitScript((id) => localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'requests'), ID);
  await useFixture(context, 'barber', (name, route) => (Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined));
  await openFixture(page, '/barber');
  const nav = page.locator('.desk-nav');
  const seen = await slide(page, '.desk', () => nav.getByRole('button', { name: 'الدور' }).click());
  expect(Math.abs(seen)).toBeGreaterThan(10);
  for (const name of ['بيع', 'المزيد', 'الطلبات']) {
    await nav.getByRole('button', { name }).first().click();
    await page.waitForTimeout(600);
    expect(await overflow(page), name).toBeLessThanOrEqual(1);
    await barOnScreen(page, '.desk-nav');
  }
});
