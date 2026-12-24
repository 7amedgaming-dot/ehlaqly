import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { openFixture, useFixture as fixture } from './fixtures';

/**
 * The location sheet (LocationGate). The device is faked in the page: what it allows, whether its service is on and what a
 * reading gives are in localStorage («fake-device»), so a test can flip a switch the way a person does in the settings.
 */
type Device = {
  permission: 'granted' | 'prompt' | 'denied';
  /** what the person answers to the system question */
  answer?: 'granted' | 'denied';
  reading?: 'ok' | 'off' | 'weak';
  /** our app with the plugin: the phone's location service */
  services?: boolean;
  delay?: number;
};
const SHOP = (id: string, name: string, distanceKm: number) => ({ id, slug: id, name, distanceKm, area: 'المعادي', cityName: 'المعادي', govName: 'القاهرة', lat: 29.96, lng: 31.25,
  isOpen: true, freeChairs: 1, queueLen: 0, minPrice: 80, photo: null, photos: [], services: [], serviceNames: [], featured: false, featuredOrder: null, opensAt: null, rating: null, ratingCount: 0, google: null });

async function setUp(context: BrowserContext, device: Device, { app = false, lang = 'ar' } = {}) {
  await fixture(context, 'customer', (name, route) => (name === 'areas_live'
    ? route.fulfill({ json: [{ name: 'المعادي', lat: 29.96, lng: 31.25, governorate: 'cairo', gov_name: 'القاهرة', city: 1 }] }) : undefined), { askLocation: true });
  const nearby: URLSearchParams[] = [];
  await context.route('**/api/nearby**', (route) => {
    const p = new URL(route.request().url()).searchParams;
    nearby.push(p);
    const shops = [SHOP('near', 'صالون القريب', 0.4), SHOP('far', 'صالون البعيد', 3)];
    return route.fulfill({ json: { google: 'off', located: p.has('lat'), radius: Number(p.get('radius')), total: 2, offset: 0, shops } });
  });
  await context.addInitScript(({ device, app, lang }) => {
    if (!localStorage.getItem('fake-device')) localStorage.setItem('fake-device', JSON.stringify(device));
    if (lang === 'en') localStorage.setItem('ehlaqly:prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('ehlaqly:prefs') ?? '{}'), lang }));
    const read = () => JSON.parse(localStorage.getItem('fake-device')!) as Device;
    const write = (patch: object) => localStorage.setItem('fake-device', JSON.stringify({ ...read(), ...patch }));
    const count = (key: string) => localStorage.setItem(key, String(Number(localStorage.getItem(key) ?? 0) + 1));
    const answer = () => { const d = read(); if (d.permission === 'prompt') { count('asked-system'); write({ permission: d.answer ?? 'denied' }); } };
    const status = Object.defineProperty(new EventTarget(), 'state', { get: () => read().permission });
    Object.defineProperty(navigator, 'permissions', { value: { query: async () => status } });
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: (ok: (p: unknown) => void, fail: (e: unknown) => void) => {
      count('readings');
      if (read().permission === 'prompt') { answer(); status.dispatchEvent(new Event('change')); }
      const d = read();
      setTimeout(() => {
        if (d.permission !== 'granted') fail({ code: 1 });
        else if (d.reading === 'off' || d.services === false) fail({ code: 2 });
        else if (d.reading === 'weak') fail({ code: 3 });
        else ok({ coords: { latitude: 30.05, longitude: 31.24, accuracy: 18 } });
      }, d.delay ?? 0);
    } } });
    if (!app) return;
    const now = async () => ({ permission: read().permission, services: read().services !== false });
    (window as unknown as { Capacitor: unknown }).Capacitor = { isNativePlatform: () => true, Plugins: { EhlaqlyLocation: {
      status: now, request: async () => { answer(); return now(); },
      openLocationSettings: async () => count('opened-location'), openAppSettings: async () => count('opened-app'),
    } } };
  }, { device, app, lang });
  return nearby;
}
const change = (page: Page, patch: Partial<Device>) => page.evaluate((x) => localStorage.setItem('fake-device', JSON.stringify({ ...JSON.parse(localStorage.getItem('fake-device')!), ...x })), patch);
/** The person comes back to the app from the settings. */
const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const counted = (page: Page, key: string) => page.evaluate((k) => Number(localStorage.getItem(k) ?? 0), key);
const sheet = (page: Page, name: string) => page.getByRole('dialog', { name });

test('allow: explains first, asks the system, shows the radar, then sorts the shops by the nearest and closes', async ({ context, page }) => {
  const nearby = await setUp(context, { permission: 'prompt', answer: 'granted', delay: 300 });
  await openFixture(page, '/explore');
  const ask = sheet(page, 'حلاقك أقرب ليك');
  await expect(ask).toContainText('فعّل صلاحية الموقع عشان نعرضلك');
  expect(await counted(page, 'readings')).toBe(0);   // nothing read before the person agrees
  await ask.getByRole('button', { name: 'تفعيل صلاحية الموقع' }).click();
  await expect(sheet(page, 'بنحدد مكانك...')).toBeVisible();
  await expect(sheet(page, 'حلاقك بقى أقرب ليك!')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('صالون القريب').first()).toBeVisible();
  await expect(page.locator('.area-btn')).toContainText('مكانك دلوقتي');
  expect(nearby.at(-1)?.get('lat')).toBe('30.05');
  // both are on: the next open says nothing
  const next = await context.newPage();
  await openFixture(next, '/explore');
  await expect(next.getByText('صالون القريب').first()).toBeVisible();
  await next.waitForTimeout(500);
  await expect(next.getByRole('dialog')).toHaveCount(0);
});

test('«مش دلوقتي» holds for this open on every screen, keeps the app usable, and the next open asks again', async ({ context, page }) => {
  await setUp(context, { permission: 'prompt' });
  await openFixture(page, '/explore');
  await sheet(page, 'حلاقك أقرب ليك').getByRole('button', { name: 'مش دلوقتي' }).click();
  await expect(page.getByText('صالون القريب').first()).toBeVisible();
  await page.getByRole('link', { name: 'حجوزاتي' }).click();
  await expect(page).toHaveURL(/bookings/);
  await comeBack(page);
  await page.reload();
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const next = await context.newPage();   // a new open, on another screen
  await openFixture(next, '/bookings');
  await expect(sheet(next, 'حلاقك أقرب ليك')).toBeVisible();
  await next.keyboard.press('Escape');
  await expect(next.getByRole('dialog')).toHaveCount(0);
});

test('an area chosen by hand is kept, and the next open still asks', async ({ context, page }) => {
  await setUp(context, { permission: 'prompt' });
  await openFixture(page, '/explore');
  await page.getByRole('button', { name: 'اختيار المنطقة يدويًا' }).click();
  await page.getByRole('group', { name: 'اختار منطقتك' }).getByRole('button', { name: /المعادي/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.area-btn')).toContainText('المعادي');
  expect(await counted(page, 'readings')).toBe(0);
  const next = await context.newPage();
  await next.addInitScript(() => { const s = JSON.parse(localStorage.getItem('ehlaqly:app')!); s.location = { lat: 29.96, lng: 31.25, label: 'المعادي', source: 'area' }; s.locationSet = true; localStorage.setItem('ehlaqly:app', JSON.stringify(s)); });
  await openFixture(next, '/explore');
  await sheet(next, 'حلاقك أقرب ليك').getByRole('button', { name: 'مش دلوقتي' }).click();
  await expect(next.locator('.area-btn')).toContainText('المعادي');
});

test('app: permission, then the closed service, then its settings, and it goes on by itself on return', async ({ context, page }) => {
  await setUp(context, { permission: 'prompt', answer: 'granted', services: false }, { app: true });
  await openFixture(page, '/explore');
  await sheet(page, 'حلاقك أقرب ليك').getByRole('button', { name: 'تفعيل صلاحية الموقع' }).click();
  const off = sheet(page, 'موقعك مقفول!');
  await off.getByRole('button', { name: 'تشغيل الموقع' }).click();
  expect(await counted(page, 'opened-location')).toBe(1);
  await comeBack(page);   // back without turning it on
  await expect(off).toBeVisible();
  await change(page, { services: true });
  await comeBack(page);
  await expect(sheet(page, 'حلاقك بقى أقرب ليك!')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // switched off later in the same open: asked again
  await change(page, { services: false });
  await comeBack(page);
  await expect(off).toBeVisible();
  await off.getByRole('button', { name: 'مش دلوقتي' }).click();
  await comeBack(page);
  await page.waitForTimeout(300);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('app: refused for good opens the app settings, and the permission taken back asks again', async ({ context, page }) => {
  await setUp(context, { permission: 'prompt', answer: 'denied', services: true }, { app: true });
  await openFixture(page, '/explore');
  const ask = sheet(page, 'حلاقك أقرب ليك');
  await ask.getByRole('button', { name: 'تفعيل صلاحية الموقع' }).click();
  await ask.getByRole('button', { name: 'افتح إعدادات التطبيق' }).click();
  expect(await counted(page, 'opened-app')).toBe(1);
  expect(await counted(page, 'asked-system')).toBe(1);
  await change(page, { permission: 'granted' });
  await comeBack(page);
  await expect(sheet(page, 'حلاقك بقى أقرب ليك!')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await change(page, { permission: 'denied' });
  await comeBack(page);
  await expect(ask).toBeVisible();
});

test('browser: a refusal says where the switch is, and a closed service is found from the failed reading', async ({ context, page }) => {
  await setUp(context, { permission: 'prompt', answer: 'denied' });
  await openFixture(page, '/explore');
  const ask = sheet(page, 'حلاقك أقرب ليك');
  await ask.getByRole('button', { name: 'تفعيل صلاحية الموقع' }).click();
  await expect(ask).toContainText('جنب عنوان الصفحة');
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 15) Chrome/150 Mobile' }));
  await change(page, { permission: 'granted', reading: 'off' });
  await page.reload();
  const off = sheet(page, 'موقعك مقفول!');   // allowed, but the reading fails
  await off.getByRole('button', { name: 'تشغيل الموقع' }).click();
  await expect(off).toContainText('اسحب الشاشة من فوق لتحت');
  await change(page, { reading: 'ok' });
  await comeBack(page);
  await expect(sheet(page, 'حلاقك بقى أقرب ليك!')).toBeVisible();
});

test('a weak signal and no internet are explained, with another try', async ({ context, page }) => {
  await setUp(context, { permission: 'prompt', answer: 'granted', reading: 'weak' });
  await openFixture(page, '/explore');
  await page.getByRole('button', { name: 'تفعيل صلاحية الموقع' }).click();
  const weak = sheet(page, 'مش قادرين نحدد مكانك');
  await expect(weak).toContainText('أخد وقت طويل');
  await context.setOffline(true);
  await weak.getByRole('button', { name: 'جرّب تاني' }).click();
  await expect(weak).toContainText('مفيش إنترنت');
  await context.setOffline(false);
  await change(page, { reading: 'ok' });
  await weak.getByRole('button', { name: 'جرّب تاني' }).click();
  await expect(sheet(page, 'حلاقك بقى أقرب ليك!')).toBeVisible();
});

test('a place asked for after browsing without one still opens the same sheet', async ({ context, page }) => {
  await setUp(context, { permission: 'prompt', answer: 'granted' });
  await openFixture(page, '/explore');
  await page.getByRole('button', { name: 'مش دلوقتي' }).click();
  await page.locator('.area-btn').click();
  await page.getByRole('button', { name: 'استخدم موقعي دلوقتي' }).click();
  await expect(sheet(page, 'حلاقك بقى أقرب ليك!')).toBeVisible();
  await expect(page.locator('.area-btn')).toContainText('مكانك دلوقتي');
});

test('one sheet at a time: the location waits for the new terms', async ({ context, page }) => {
  await setUp(context, { permission: 'prompt' });
  await context.route('**/rpc/my_terms_status', (route) => route.fulfill({ json: { needs: true, required: 'x', summary: '' } }));
  await context.route('**/rpc/accept_terms', (route) => route.fulfill({ json: null }));
  await openFixture(page, '/explore');
  const terms = page.getByRole('alertdialog');
  await expect(terms).toBeVisible();
  await expect(sheet(page, 'حلاقك أقرب ليك')).toBeHidden();
  await terms.getByRole('button').click();
  await expect(sheet(page, 'حلاقك أقرب ليك')).toBeVisible();
});

test('English, dark and a small phone: left to right, nothing cut off', async ({ context, page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await setUp(context, { permission: 'prompt' }, { lang: 'en' });
  await openFixture(page, '/explore');
  const ask = sheet(page, 'Your barber, closer to you');
  await expect(ask.getByRole('button', { name: 'Allow location' })).toBeVisible();
  await expect(ask.getByRole('button', { name: 'Not now' })).toBeInViewport();
  expect(await page.evaluate(() => [document.documentElement.dir, document.documentElement.scrollWidth <= innerWidth])).toEqual(['ltr', true]);
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.loc-sheet'))).toBe(true);
});
