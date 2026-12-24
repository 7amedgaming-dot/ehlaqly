import { expect, test } from '@playwright/test';
import { useFixture, openFixture } from './fixtures';

/**
 * #310: a customer without GPS picks the governorate, then a city that has live shops (never a free address).
 * With no shop in 5 km the search widens by itself to the next step (10 km, Location 2.0) and says so. Every request goes to the local fixture.
 */
const AREAS = [
  { name: 'مدينة نصر', city: 1, governorate: 'cairo', gov_name: 'القاهرة', lat: 30.06, lng: 31.33, shops: 3 },
  { name: 'السويس', city: 200, governorate: 'suez', gov_name: 'السويس', lat: 29.97, lng: 32.53, shops: 1 },
  { name: 'الأربعين', name_en: 'El Arbaeen', city: 201, governorate: 'suez', gov_name: 'السويس', lat: 29.98, lng: 32.54, shops: 1 },
];
const SHOP = { id: 's1', slug: 'suez-shop', name: 'صالون السويس', area: 'شارع الجيش', lat: 29.9, lng: 32.6, distanceKm: 9.8, placeId: null,
  isOpen: true, queueLen: 0, freeChairs: 1, chairs: 2, offer: null, hours: '', minPrice: 80, photo: null, everywhere: false, badge: false,
  services: [], serviceNames: [], featured: false, featuredOrder: null, opensAt: null, rating: null, ratingCount: 0, google: null };

test('a customer picks the governorate then the city, and an empty 5 km search widens by itself', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await useFixture(context, 'customer', (name, route) => (name === 'areas_live' ? route.fulfill({ json: AREAS }) : undefined), { askLocation: true });
  const radii: number[] = [];
  await context.route('**/api/nearby**', (route) => {
    const r = Number(new URL(route.request().url()).searchParams.get('radius'));
    radii.push(r);
    return route.fulfill({ json: { google: 'off', located: true, radius: r, total: r >= 10 ? 1 : 0, offset: 0, shops: r >= 10 ? [SHOP] : [] } });
  });
  await context.route('**/api/places**', (route) => route.fulfill({ json: { places: [] } }));
  await openFixture(page, '/explore');

  const permission = page.getByRole('dialog', { name: 'حلاقك أقرب ليك' });
  await permission.getByRole('button', { name: 'اختيار المنطقة يدويًا' }).click();
  const picker = page.getByRole('group', { name: 'اختار منطقتك' });
  await expect(picker.getByRole('button')).toHaveCount(3);
  await page.getByLabel('المحافظة').selectOption('suez');
  await expect(picker.getByRole('button')).toHaveCount(2);
  await page.getByLabel('ابحث عن منطقتك').fill('arbaeen');   // an English name finds its area too
  await expect(picker.getByRole('button')).toHaveText(['الأربعين']);
  await page.getByLabel('ابحث عن منطقتك').fill('');
  await picker.getByRole('button', { name: 'السويس', exact: true }).click();

  await expect(permission).toHaveCount(0);
  await expect(page.getByText(/فوسّعنا البحث لحد/)).toBeVisible();
  await expect(page.getByText('صالون السويس').first()).toBeVisible();
  expect(radii).toEqual([5, 10]);
});

test('a search with no result nearby keeps its text when the customer browses without a location', async ({ context, page }) => {
  await useFixture(context, 'customer', (name, route) => (name === 'areas_live' ? route.fulfill({ json: AREAS }) : undefined), { askLocation: true });
  await context.route('**/api/nearby**', (route) => {
    const p = new URL(route.request().url()).searchParams;
    const shops = !p.has('lat') && p.get('q') === 'السويس' ? [{ ...SHOP, name: 'صالون الجيش', cityName: 'السويس', distanceKm: null }] : [];   // the text is only in its city
    return route.fulfill({ json: { google: 'off', located: p.has('lat'), radius: Number(p.get('radius')), total: shops.length, offset: 0, shops } });
  });
  await context.route('**/api/places**', (route) => route.fulfill({ json: { places: [] } }));
  await openFixture(page, '/explore');
  await page.getByRole('button', { name: 'اختيار المنطقة يدويًا' }).click();
  await page.getByRole('group', { name: 'اختار منطقتك' }).getByRole('button', { name: /مدينة نصر/ }).click();
  const search = page.getByRole('searchbox', { name: 'ابحث باسم المحل أو المنطقة أو الخدمة' });
  await search.fill('السويس');
  await page.getByRole('button', { name: 'تصفح من غير موقع' }).click();
  await expect(search).toHaveValue('السويس');
  await expect(page.getByText('صالون الجيش').first()).toBeVisible();
});

test('glass puts the nearest open shop first and keeps booking, details, directions and favorites separate', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await useFixture(context, 'customer', (name, route) => name === 'areas_live' ? route.fulfill({ json: AREAS }) : undefined, { askLocation: true });
  const shops = [
    { ...SHOP, distanceKm: 0.4 },
    { ...SHOP, distanceKm: 0.8, id: 's2', slug: 'second', name: 'محل تاني', rating: 4.8, ratingCount: 20 },
    { ...SHOP, distanceKm: 1.2, id: 's3', slug: 'closed', name: 'محل مقفول', isOpen: false, minPrice: null },
  ];
  await context.route('**/api/nearby**', route => route.fulfill({ json: { google: 'off', located: true, radius: 5, total: 3, offset: 0, shops } }));
  await context.route('**/api/places**', route => route.fulfill({ json: { places: [] } }));
  await openFixture(page, '/explore');
  await page.getByRole('button', { name: 'اختيار المنطقة يدويًا' }).click();
  await page.getByRole('group', { name: 'اختار منطقتك' }).getByRole('button', { name: 'السويس', exact: true }).click();
  const hero = page.locator('.lg-shop.near');
  await expect(hero.locator('.lg-cta')).toHaveAttribute('href', '/s/suez-shop#book');
  await expect(page.locator('.lg-shop')).toHaveCount(3);
  await expect(page.locator('.lg-shop .fav-btn')).toHaveCount(3);
  const card = page.locator('.nearby-cards .lg-shop').first();
  await expect(card.locator('.lg-tag')).toContainText('4.8');
  await expect(card.locator('.lg-location a')).toHaveAttribute('target', '_blank');
  await expect(card.locator('.lg-details')).toHaveAttribute('href', '/s/second');
  await expect(card.getByRole('link', { name: 'احجز دورك' })).toHaveAttribute('href', '/s/second#book');
  await expect(page.locator('.lg-shop').getByRole('link', { name: 'احجز ميعاد' })).toHaveAttribute('href', '/s/closed#book');
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.locator('.lg-shop').evaluateAll(cards => cards.every(c => {
      const box = c.querySelector('.lg-cta')!.getBoundingClientRect();
      return c.scrollWidth <= c.clientWidth + 1 && box.width >= 132 && box.height >= 54;
    }))).toBe(true);
  }
  await page.getByRole('button', { name: 'المتاح الآن', exact: true }).click();
  await expect(page.locator('.lg-shop')).toHaveCount(2);
});
