import { expect, test } from '@playwright/test';

test.describe('landing booking journey', () => {
  test('shows the customer phone and barber laptop in the hero', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    const scene = page.getByTestId('hero-booking-animation');
    await expect(scene).toBeVisible();
    await expect(scene.locator('.eh-demo-label')).toBeVisible();
    await expect(scene.locator('.eh-phone-wrap')).toBeVisible();
    await expect(scene.locator('.eh-laptop')).toBeVisible();
    await expect(scene).toHaveAttribute('data-motion', /^(playing|static)$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });

  test('switches the customer screen as one panel at a time', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, get: () => 8 });
      Object.defineProperty(navigator, 'deviceMemory', { configurable: true, get: () => 8 });
    });
    await page.goto('/');
    const scene = page.getByTestId('hero-booking-animation');
    await expect(scene).toHaveAttribute('data-motion', 'playing');
    for (const stage of ['launch', 'home', 'shops', 'shop', 'time', 'sent', 'confirmed']) {
      await expect(scene).toHaveAttribute('data-phone-stage', stage, { timeout: 10000 });
      await expect(scene.locator('.eh-phone-stage.is-active')).toHaveCount(1);
    }
  });

  test('uses the confirmed static scene when reduced motion is enabled', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const scene = page.getByTestId('hero-booking-animation');
    await expect(scene).toHaveAttribute('data-motion', 'static');
    await expect(scene.getByRole('link', { name: /ابدأ تجربتك الآن/ })).toBeVisible();
    await expect(scene.locator('.eh-phone-confirmed.is-active')).toBeVisible();
    await expect(scene.locator('.eh-phone-stage.is-active')).toHaveCount(1);
  });

  test('uses the site light and dark color tokens', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByTestId('hero-booking-animation')).toHaveAttribute('data-motion', 'static');
    const light = await page.locator('.eh-phone-screen').evaluate((node) => getComputedStyle(node).backgroundColor);
    await page.locator('html').evaluate((node) => node.setAttribute('data-theme', 'dark'));
    const dark = await page.locator('.eh-phone-screen').evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(light).not.toBe(dark);
  });

  test('keeps the scene within a narrow mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const scene = page.getByTestId('hero-booking-animation');
    await expect(scene).toBeVisible();
    const box = await scene.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    const deviceBoxes = await Promise.all([
      scene.locator('.eh-phone-wrap').boundingBox(),
      scene.locator('.eh-laptop').boundingBox(),
    ]);
    for (const device of deviceBoxes) {
      expect(device).not.toBeNull();
      expect(device!.x).toBeGreaterThanOrEqual(box!.x);
      expect(device!.x + device!.width).toBeLessThanOrEqual(box!.x + box!.width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
  test('loads the genuine barber app captures inside the laptop screen', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const screenshots = page.locator('.eh-real-barber-screens img');
    await expect(screenshots).toHaveCount(3);
    for (const screenshot of await screenshots.all()) {
      await expect.poll(() => screenshot.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    }
  });

  test('keeps laptop and phone apart on desktop and mobile', async ({ page }) => {
    for (const width of [1280, 768, 375, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      const scene = page.getByTestId('hero-booking-animation');
      const laptop = await scene.locator('.eh-laptop').boundingBox();
      const phone = await scene.locator('.eh-phone-wrap').boundingBox();
      expect(laptop).not.toBeNull();
      expect(phone).not.toBeNull();
      const overlaps = laptop!.x < phone!.x + phone!.width
        && laptop!.x + laptop!.width > phone!.x
        && laptop!.y < phone!.y + phone!.height
        && laptop!.y + laptop!.height > phone!.y;
      expect(overlaps, `devices overlap at ${width}px`).toBe(false);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  });

});