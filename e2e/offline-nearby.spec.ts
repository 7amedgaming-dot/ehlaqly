import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

test('offline reopen shows cached public shop names only on customer discovery', async ({ context, page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.evaluate(() => {
    localStorage.setItem('ehlaqly:nearby:last-page', JSON.stringify({
      at: Date.now(), areaLabel: 'الدقي',
      data: { shops: [{ name: 'صالون محفوظ', isOpen: true, minPrice: 50 }] },
    }));
  });
  await context.setOffline(true);
  await page.goto('/explore');
  await expect(page.getByRole('heading', { name: 'مفيش إنترنت دلوقتي' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /آخر حلاقين ظهروا لك.*الدقي/ })).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveText('صالون محفوظ');
  await expect(page.getByText('50', { exact: true })).toHaveCount(0);
  await page.goto('/barber');
  await expect(page).toHaveURL(/\/barber$/);
  await expect(page.getByRole('heading', { name: 'مفيش إنترنت دلوقتي' })).toBeVisible();
  await expect(page.getByText('صالون محفوظ')).toHaveCount(0);
  await context.setOffline(false);
  await expect(page.getByRole('heading', { name: 'مفيش إنترنت دلوقتي' })).toHaveCount(0);
});

test('saves a successful nearby search for a new offline tab and stops showing expired results', async ({ context, page }) => {
  await context.addInitScript(() => {
    localStorage.setItem('ehlaqly:intro-played', '1');
    localStorage.setItem('ehlaqly:app', JSON.stringify({
      v: 1, me: { loggedIn: false, role: null, name: '', phone: '' },
      location: { lat: 30.03, lng: 31.2, label: 'الدقي', source: 'area' }, locationSet: true,
    }));
  });
  await context.route('**/api/nearby?*', (route) => route.fulfill({
    json: {
      google: 'off', located: true, radius: 5, total: 1, offset: 0,
      shops: [{
        id: 'nearby-offline-fixture', slug: 'nearby-offline-fixture', name: 'صالون من نتائج البحث',
        area: 'الدقي', lat: 30.03, lng: 31.2, distanceKm: 0.2, placeId: null,
        isOpen: true, queueLen: 0, freeChairs: 1, chairs: 1, offer: null, hours: '', minPrice: 80,
        photo: null, everywhere: false, badge: false, services: [], serviceNames: [],
        featured: false, featuredOrder: null, opensAt: null, rating: null, ratingCount: 0, google: null,
      }],
    },
  }));
  await page.goto('/explore');
  await expect(page.getByText('صالون من نتائج البحث', { exact: true }).first()).toBeVisible();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('ehlaqly:nearby:last-page') ?? 'null')?.areaLabel === 'الدقي');
  await page.close();

  await context.setOffline(true);
  const reopened = await context.newPage();
  await reopened.goto('/explore');
  await expect(reopened.getByRole('heading', { name: /آخر حلاقين ظهروا لك.*الدقي/ })).toBeVisible();
  await expect(reopened.getByRole('listitem')).toHaveText('صالون من نتائج البحث');

  await reopened.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('ehlaqly:nearby:last-page') ?? 'null');
    localStorage.setItem('ehlaqly:nearby:last-page', JSON.stringify({ ...saved, at: Date.now() - 25 * 60 * 60 * 1000 }));
  });
  await reopened.reload();
  await expect(reopened.getByRole('heading', { name: 'مفيش إنترنت دلوقتي' })).toBeVisible();
  await expect(reopened.getByRole('listitem')).toHaveCount(0);
});
