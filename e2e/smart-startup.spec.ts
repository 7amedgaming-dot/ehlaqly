import { expect, test } from '@playwright/test';
import { ID, useFixture } from './fixtures';

test('opens the barber desk from the Supabase session after a repeat launch', async ({ context, page }) => {
  await useFixture(context, 'customer', (name, route) => {
    if (name === 'whoami') return route.fulfill({ json: { id: ID, role: 'barber', is_admin: false } });
    if (name === 'my_shops') return route.fulfill({ json: [{ id: ID, slug: 'startup', name: 'Startup fixture',
      plan: 'start', tier: 3, mode: 'simple', owner: true, is_verified: true, is_open: true, state: 'active' }] });
    return undefined;
  });
  await context.addInitScript(() => localStorage.setItem('ehlaqly:intro-played', '1'));
  await page.goto('/');
  await expect(page.locator('.intro.in')).toBeVisible();
  await page.getByRole('button', { name: 'تخطي المقدمة' }).click();
  await expect(page).toHaveURL(/\/barber$/);
  await expect(page.locator('.intro')).toHaveCount(0);
});

test('opening intro replays after reload and supports tap or natural completion', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ehlaqly:intro-played', '1');
    sessionStorage.setItem('ehlaqly:intro-seen', '1');
  });
  await page.goto('/');
  await expect(page.locator('.intro.in')).toBeVisible();
  await page.locator('.intro-stage').click();
  await expect(page.locator('.intro')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.intro.in')).toBeVisible();
  await expect(page.locator('.intro')).toHaveCount(0, { timeout: 7000 });
});
