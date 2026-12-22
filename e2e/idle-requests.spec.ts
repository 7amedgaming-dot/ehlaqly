import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';

/** L04-14: an open page left alone asks for little, and a page in the background asks for nothing. */
test('the maintenance bar and the look share one app_flags call, and a hidden page stays quiet', async ({ context, page }) => {
  const calls: string[] = [];
  let on = true;
  await useFixture(context, 'customer', (name, route) => {
    calls.push(name);
    return name === 'app_flags' ? route.fulfill({ json: { maintenance: { on, message: 'صيانة سريعة' } } }) : undefined;
  });
  const count = (name: string) => calls.filter((c) => c === name).length;
  await page.clock.install();
  await openFixture(page, '/settings');
  const bar = page.locator('.maintenance-bar');
  await expect(bar).toHaveText('صيانة سريعة');
  expect(count('app_flags')).toBe(1);

  on = false;
  await page.clock.runFor(60_000);
  await expect(bar).toHaveCount(0);
  expect(count('app_flags')).toBe(2);

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { get: () => true });
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  calls.length = 0;
  await page.clock.runFor(11 * 60_000);
  expect(calls.filter((c) => c === 'app_flags' || c === 'banners_now')).toEqual([]);
});
