import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

const PHOTO = (n: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><text y="8">${n}</text></svg>`)}`;

/** Shop photos on a phone: 24px tap targets for the dots, and a swipe moves to the next photo. */
test('shop gallery dots are easy to tap and a swipe changes the photo', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  await useFixture(context, 'customer', (name, route) => {
    const replies: Record<string, unknown> = {
      shop_public: { id: ID, slug: 'fixture', name: 'صالون الاختبار', area: 'المعادي', lat: 30, lng: 31, photos: [PHOTO(1), PHOTO(2), PHOTO(3)],
        hours: '', offer: null, rating_avg: 0, rating_count: 0, is_open: true, bookable: true, chairs: [], queue_len: 0, free_chairs: 1,
        google_place_id: null, mode: 'system', services: [{ key: 'hair', name: 'قص شعر', price: 90, duration_min: 25 }] },
      shop_loyalty: null, shop_book_window: { ahead_days: 7 },
      shop_queue_state: { now_open: true, reason: null, wait_min: 0, limit: null },
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/s/fixture');
  const dots = page.getByRole('group', { name: 'صور المحل' }).getByRole('button');
  await expect(dots).toHaveCount(3);
  // layout size, not the on-screen box: the page may still be in its entrance animation
  const sizes = await dots.evaluateAll((els) => els.map((e) => [(e as HTMLElement).offsetWidth, (e as HTMLElement).offsetHeight]));
  for (const [w, h] of sizes) { expect(w).toBeGreaterThanOrEqual(24); expect(h).toBeGreaterThanOrEqual(24); }
  await expect(dots.nth(0)).toHaveAttribute('aria-current', 'true');

  // swipe right on an Arabic (RTL) page → the next photo
  const img = page.locator('.shop-gallery > img');
  const b = (await img.boundingBox())!;
  const y = b.y + b.height / 2;
  await img.dispatchEvent('touchstart', { touches: [{ identifier: 1, clientX: b.x + 60, clientY: y }], changedTouches: [{ identifier: 1, clientX: b.x + 60, clientY: y }] });
  await img.dispatchEvent('touchend', { touches: [], changedTouches: [{ identifier: 1, clientX: b.x + 200, clientY: y }] });
  await expect(dots.nth(1)).toHaveAttribute('aria-current', 'true');

  await dots.nth(2).click();
  await expect(dots.nth(2)).toHaveAttribute('aria-current', 'true');
  await context.close();
});

/** Found on the live site: at 320 px the three booking steps pushed the shop page 22 px sideways. */
for (const width of [320, 360, 375]) {
  test(`the shop page has no sideways scroll at ${width} px`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height: 740 } });
    const page = await context.newPage();
    await useFixture(context, 'customer', (name, route) => {
      const replies: Record<string, unknown> = {
        shop_public: { id: ID, slug: 'fixture', name: 'صالون الاختبار', area: 'المعادي', lat: 30, lng: 31, photos: [],
          hours: '', offer: null, rating_avg: 0, rating_count: 0, is_open: true, bookable: true, chairs: [], queue_len: 0, free_chairs: 1,
          google_place_id: null, mode: 'system', services: [{ key: 'hair', name: 'قص شعر', price: 90, duration_min: 25 }] },
        shop_loyalty: null, shop_book_window: { ahead_days: 7 },
        shop_queue_state: { now_open: true, reason: null, wait_min: 0, limit: null },
      };
      return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
    });
    await openFixture(page, '/s/fixture');
    await expect(page.locator('.book-steps')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `width ${width}`).toBeLessThanOrEqual(0);
    // the floating bottom bar never covers the fixed booking button
    // polled: the button rises into place when the page opens
    await expect.poll(async () => {
      const button = (await page.locator('.book-sticky .btn').boundingBox())!, bar = (await page.locator('.bottom-nav').boundingBox())!;
      return bar.y - (button.y + button.height);
    }, { message: `button above the bar at ${width}` }).toBeGreaterThanOrEqual(0);
    await context.close();
  });
}
