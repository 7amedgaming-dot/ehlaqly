import { expect, test } from '@playwright/test';
import { useFixture, openFixture } from './fixtures';

/**
 * #310: a customer without GPS picks the governorate, then a city that has live shops (never a free address).
 * With no shop in 5 km the search widens by itself to the next step (10 km, Location 2.0) and says so. Every request goes to the local fixture.
 */
const AREAS = [
  { name: 'مدينة نصر', city: 1, governorate: 'cairo', gov_name: 'القاهرة', lat: 30.06, lng: 31.33, shops: 3 },
  { name: 'السويس', city: 200, governorate: 'suez', gov_name: 'السويس', lat: 29.97, lng: 32.53, shops: 1 },
  { name: 'الأربعين', city: 201, governorate: 'suez', gov_name: 'السويس', lat: 29.98, lng: 32.54, shops: 1 },
];
const SHOP = { id: 's1', slug: 'suez-shop', name: 'صالون السويس', area: 'شارع الجيش', lat: 29.9, lng: 32.6, distanceKm: 9.8, placeId: null,
  isOpen: true, queueLen: 0, freeChairs: 1, chairs: 2, offer: null, hours: '', minPrice: 80, photo: null, everywhere: false, badge: false,
  services: [], serviceNames: [], featured: false, featuredOrder: null, opensAt: null, rating: null, ratingCount: 0, google: null };

test('a customer picks the governorate then the city, and an empty 5 km search widens by itself', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await useFixture(context, 'customer', (name, route) => (name === 'areas_live' ? route.fulfill({ json: AREAS }) : undefined));
  const radii: number[] = [];
  await context.route('**/api/nearby**', (route) => {
    const r = Number(new URL(route.request().url()).searchParams.get('radius'));
    radii.push(r);
    return route.fulfill({ json: { google: 'off', located: true, radius: r, total: r >= 10 ? 1 : 0, offset: 0, shops: r >= 10 ? [SHOP] : [] } });
  });
  await context.route('**/api/places**', (route) => route.fulfill({ json: { places: [] } }));
  await openFixture(page, '/explore');

  const permission = page.getByRole('dialog', { name: 'حلاقك أقرب ليك 📍' });
  await permission.getByRole('button', { name: 'اختيار المنطقة يدويًا' }).click();
  const picker = page.getByRole('group', { name: 'اختار منطقتك' });
  await expect(picker.getByRole('button')).toHaveCount(3);
  await page.getByLabel('المحافظة').selectOption('suez');
  await expect(picker.getByRole('button')).toHaveCount(2);
  await picker.getByRole('button', { name: 'السويس', exact: true }).click();

  await expect(permission).toHaveCount(0);
  await expect(page.getByText(/فوسّعنا البحث لحد/)).toBeVisible();
  await expect(page.getByText('صالون السويس').first()).toBeVisible();
  expect(radii).toEqual([5, 10]);
});
