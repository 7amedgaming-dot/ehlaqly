import { expect, test } from '@playwright/test';

/** Launch review P1-1: a public shop page paints the shop from the server, not the «احلقلي» boot screen. */
test('the shop name, services and prices are in the page before any script runs', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/s/fixture-ssr');
  await expect(page.locator('h1')).toHaveText('صالون السيرفر');
  await expect(page.locator('.customer-services .svc').first()).toContainText(/95|٩٥/);
  await expect(page.locator('.boot')).toHaveCount(0);
  await context.close();
});

test('the server-rendered shop hydrates without errors and takes a service pick', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  // no account on this device; browser calls get empty fixture replies, and shop_public is never asked again
  const asked: string[] = [];
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://localhost:3179') return route.continue();
    if (url.origin !== 'http://127.0.0.1:3199') return route.abort();
    const name = url.pathname.split('/').at(-1) ?? '';
    asked.push(name);
    return route.fulfill({ json: name === 'shop_queue_state' ? { now_open: true, reason: null, wait_min: 0, limit: null } : [] });
  });
  await page.goto('/s/fixture-ssr', { waitUntil: 'networkidle' });
  const hair = page.locator('.customer-services .svc').first();
  await hair.click();
  await expect(hair).toHaveAttribute('aria-pressed', 'true');
  expect(asked).not.toContain('shop_public');
  expect(errors.filter((e) => /hydrat|did not match/i.test(e))).toEqual([]);
});

/** Review 2026-12-14: an English visitor got React #418 (text mismatch) because prices read <html lang> while hydrating. */
test('the server-rendered shop hydrates cleanly for an English visitor', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ lang: 'en' })));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://localhost:3179') return route.continue();
    if (url.origin !== 'http://127.0.0.1:3199') return route.abort();
    const name = url.pathname.split('/').at(-1) ?? '';
    return route.fulfill({ json: name === 'shop_queue_state' ? { now_open: true, reason: null, wait_min: 0, limit: null } : [] });
  });
  await page.goto('/s/fixture-ssr', { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.customer-services .svc').first()).toContainText('95');
  await expect(page.getByText('Shop code 1024')).toBeVisible();
  expect(errors.filter((e) => /418|hydrat|did not match/i.test(e))).toEqual([]);
});
