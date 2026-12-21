import { test, expect } from '@playwright/test';
import { useFixture, openFixture } from './fixtures';

test('central appearance locks both controls, survives offline refresh and restores personal choices', async ({ context, page }) => {
  let enabled = true;
  let unavailable = false;
  await useFixture(context, 'customer', (name, route) => {
    if (name === 'app_flags') return unavailable ? route.abort() : route.fulfill({ json: {
      central_appearance: { on: enabled, message: JSON.stringify({ theme: 'dark', style: 'glass' }) },
    } });
    if (name === 'my_settings') return route.fulfill({ json: { theme: 'light', style: 'classic', lang: 'ar', motion: 'reduce' } });
  });
  await openFixture(page, '/settings');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-style', 'glass');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(html).toHaveAttribute('data-motion', 'reduce');
  await expect(page.getByRole('button', { name: /Liquid Glass/ })).toBeDisabled();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ehlaqly:prefs') || '{}').style)).toBe('classic');
  unavailable = true;
  await page.reload();
  await expect(html).toHaveAttribute('data-style', 'glass');
  await expect(page.getByRole('button', { name: /Liquid Glass/ })).toBeDisabled();
  unavailable = false; enabled = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(html).toHaveAttribute('data-style', 'classic');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('button', { name: /Liquid Glass/ })).toBeEnabled();
});
