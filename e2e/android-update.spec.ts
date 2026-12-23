import { expect, test, type Page } from '@playwright/test';
import { ANDROID_PLAY_BUILD } from '../src/lib/android-update';
import { openFixture, useFixture } from './fixtures';

/** V4 7.8: an old Android app is told about the new version on Google Play, and can put it off. */
const insideApp = (page: Page, build: number) => page.addInitScript((b) => {
  (window as unknown as { Capacitor: object }).Capacitor = { isNativePlatform: () => true, Plugins: { App: {
    getInfo: () => Promise.resolve({ id: 'com.ehlaqly.app', version: '2.0', build: String(b) }),
    getLaunchUrl: () => Promise.resolve(undefined), addListener: () => Promise.resolve({ remove: () => Promise.resolve() }),
  } } };
}, build);

test('an old app gets the update link, and «مش دلوقتي» keeps it away', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await useFixture(context, 'customer');
  await insideApp(page, ANDROID_PLAY_BUILD - 1);
  await openFixture(page, '/account');
  const note = page.getByTestId('android-update');
  await expect(note.getByRole('link', { name: 'حدّث دلوقتي' })).toHaveAttribute('href', 'https://play.google.com/store/apps/details?id=com.ehlaqly.app');
  await expect(page.locator('.account-version')).toContainText(`(${ANDROID_PLAY_BUILD - 1})`);   // the build shows at the end of «حسابي»
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await note.getByRole('button', { name: 'مش دلوقتي' }).click();
  await expect(note).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.account-version')).toContainText(`(${ANDROID_PLAY_BUILD - 1})`);
  await expect(note).toHaveCount(0);
});

test('the version on Google Play is not asked to update', async ({ context, page }) => {
  await useFixture(context, 'customer');
  await insideApp(page, ANDROID_PLAY_BUILD);
  await openFixture(page, '/account');
  await expect(page.locator('.account-version')).toContainText(`(${ANDROID_PLAY_BUILD})`);
  await expect(page.getByTestId('android-update')).toHaveCount(0);
});
