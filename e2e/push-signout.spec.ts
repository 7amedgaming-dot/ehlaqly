import { expect, test } from '@playwright/test';
import { openFixture, useFixture as setupTestRoutes } from './fixtures';

/** L05-18: a phone that signed out must not keep getting the account's notifications. */
for (const stuck of [false, true]) {
  test(`signing out ends this device's notifications${stuck ? ', and a stuck browser does not block it' : ''}`, async ({ context, page }) => {
    await setupTestRoutes(context, 'customer');
    await context.addInitScript((stuck) => {
      const unsubscribe = () => new Promise<boolean>((done) => {
        sessionStorage.setItem('push', 'asked');
        if (!stuck) setTimeout(() => { sessionStorage.setItem('push', 'ended, still on ' + location.pathname); done(true); }, 300);
      });
      const registration = { pushManager: { getSubscription: async () => ({ unsubscribe }) }, update: async () => {} };
      navigator.serviceWorker.getRegistration = (async () => registration) as never;
    }, stuck);
    await openFixture(page, '/account');
    expect(await page.evaluate(() => sessionStorage.getItem('push'))).toBeNull();
    await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
    await expect(page).toHaveURL('/');
    // the page leaves only after the browser has let go of the subscription
    expect(await page.evaluate(() => sessionStorage.getItem('push'))).toBe(stuck ? 'asked' : 'ended, still on /account');
    expect(await page.evaluate(() => localStorage.getItem('ehlaqly-auth'))).toBeNull();
  });
}
