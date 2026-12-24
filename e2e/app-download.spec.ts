import { expect, test } from '@playwright/test';

const PLAY = 'https://play.google.com/store/apps/details?id=com.ehlaqly.app';

/** «نزّل التطبيق»: the landing links to /app, which opens the visitor's own device first, with a big button and pictured steps. */
test('landing links to the download page; a computer visitor gets the computer steps first', async ({ page }) => {
  await page.goto('/');
  const link = page.getByTestId('landing-download-page');
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await expect(page).toHaveURL(/\/app$/);
  const pc = page.locator('#computer');
  await expect(pc).toHaveAttribute('data-mine', '1');
  await expect(pc).toHaveAttribute('open', '');
  await expect(pc.getByRole('button', { name: /ثبّت احلقلي على الكمبيوتر/ })).toBeVisible();
  await expect(pc.locator('.dl-steps > li')).toHaveCount(4);
  await expect(pc.locator('.dl-steps svg[role="img"]')).toHaveCount(4);
  // other devices stay closed until picked, and a chip opens its section
  const android = page.locator('#android');
  await expect(android).not.toHaveAttribute('open', '');
  await page.locator('.dl-chips a[href="#android"]').click();
  await expect(android).toHaveAttribute('open', '');
  // Google Play first, the APK stays a second choice
  await expect(android.getByTestId('android-play')).toHaveAttribute('href', PLAY);
  await expect(android.getByRole('link', { name: /نزّل الأبليكيشن/ })).toHaveAttribute('href', '/ehlaqly.apk');
  await expect(android.locator('.dl-steps > li')).toHaveCount(5);
  // the Google Play card is a real store link in the page's own button style, no more «قريبًا»
  const play = page.getByTestId('play-badge');
  await expect(play).toHaveAttribute('href', PLAY);
  await expect(play).toHaveAttribute('target', '_blank');
  await expect(play).toHaveAccessibleName('احصل عليه من Google Play');
  await expect(play).toHaveClass(/\bbtn\b/);
  await expect(page.locator('#play')).not.toContainText('قريبًا');
  await expect(page.getByText('علامات تجارية مملوكة لشركة Google LLC')).toBeVisible();
});

for (const [device, userAgent, id] of [
  ['Android', 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36', 'android'],
  ['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1', 'iphone'],
] as const) {
  test(`${device} visitor sees the ${id} section first and open`, async ({ browser }) => {
    const context = await browser.newContext({ userAgent, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      await page.goto('/app');
      const mine = page.locator(`#${id}`);
      await expect(mine).toHaveAttribute('data-mine', '1');
      await expect(mine).toHaveAttribute('open', '');
      await expect(page.locator('#computer')).not.toHaveAttribute('open', '');
      const [a, b] = await Promise.all([mine.boundingBox(), page.locator('#computer').boundingBox()]);
      expect(a!.y).toBeLessThan(b!.y);
      await expect(mine.locator('.dl-big').first()).toBeVisible();
      await expect(mine.locator('.dl-steps svg[role="img"]')).toHaveCount(5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    } finally { await context.close(); }
  });
}

/** V4 3.1: the Play link, the APK and a browser install are counted by kind and device only. */
test('the download page counts Play, APK and browser installs without anything about the person', async ({ page, context }) => {
  const sent: string[] = [];
  await context.route('**/api/lp', (r) => { sent.push(r.request().postData() ?? ''); return r.fulfill({ status: 204 }); });
  await context.route('https://play.google.com/**', (r) => r.fulfill({ body: 'play' }));
  await page.goto('/app');
  await expect(page.locator('#computer')).toHaveAttribute('data-mine', '1');
  await page.getByTestId('play-badge').click();
  await page.locator('.dl-chips a[href="#android"]').click();
  await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: /نزّل الأبليكيشن/ }).click()]);
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect.poll(() => sent.map((x) => JSON.parse(x))).toEqual([
    { kind: 'play_open', section: 'computer' }, { kind: 'apk_download', section: 'computer' }, { kind: 'pwa_installed', section: 'computer' }]);
});

/** Admin 4.0 4.2أ: an open page is counted once per five minutes for the whole device, and only its kind is sent. */
test('an open page is counted once per five minutes, with the kind only', async ({ page, context }) => {
  const sent: string[] = [];
  await context.route('**/api/open', (r) => { sent.push(r.request().postData() ?? ''); return r.fulfill({ status: 204 }); });
  await page.clock.install({ time: new Date('2026-12-24T10:00:30Z') });
  await page.goto('/admin');
  await page.clock.runFor(70_000);
  expect(sent).toEqual([]);
  await page.goto('/app');
  await page.clock.runFor(130_000);
  await expect.poll(() => sent).toEqual(['{"kind":"visitor"}']);
  await page.goto('/barbers');
  await page.clock.runFor(20_000);
  expect(sent).toHaveLength(1);
  await page.clock.runFor(300_000);
  await expect.poll(() => sent.length).toBe(2);
});

/** V4 3.2: opening the site is one visit; moving between pages or opening it again soon is not another. */
test('a visit is counted once, with the device and the source only', async ({ page, context }) => {
  const sent: string[] = [];
  await context.route('**/api/visit', (r) => { sent.push(r.request().postData() ?? ''); return r.fulfill({ status: 204 }); });
  await page.goto('/admin');
  await page.waitForLoadState('networkidle');
  expect(sent).toEqual([]);
  await page.goto('/app?utm_source=facebook');
  await expect.poll(() => sent.map((x) => JSON.parse(x))).toEqual([{ device: 'computer', source: 'facebook', first: true }]);
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  expect(sent).toHaveLength(1);
  // half an hour later; from an admin page, because leaving a counted page saves «seen now»
  await page.goto('/admin');
  await page.evaluate(() => { const [day] = localStorage.getItem('ehlaqly:visit')!.split('|'); localStorage.setItem('ehlaqly:visit', `${day}|${Date.now() - 31 * 60_000}`); });
  await page.goto('/');
  await expect.poll(() => sent.length).toBe(2);
  expect(JSON.parse(sent[1])).toMatchObject({ device: 'computer', first: false });
});
