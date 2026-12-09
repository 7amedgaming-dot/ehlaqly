import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/** Ehlaqly 2.0 decision 16: a short hint the first time a section opens; «فهمت» hides it on this device. */
test('each section shows its hint once, and «فهمت» remembers it', async ({ context, page }) => {
  await context.addInitScript(({ id }) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'queue'); localStorage.setItem(`ehlaqly:tour:v1:${id}`, '1'); sessionStorage.setItem('seeded', '1'); } }, { id: ID });
  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['queue', 'requests'] },
      shop_my_access: { role: 'owner', perms: ['queue'] },
      shop_state: { chairs: [], queue: [] }, shop_requests: [], shop_dashboard: { bookings: 0, served: 0, sales: { total: 0 } },
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const hint = page.locator('.first-hint');
  await expect(hint).toContainText('ابدأ الزبون اللي بعده');
  await hint.getByRole('button', { name: 'فهمت' }).click();
  await expect(hint).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'الكراسي' })).toBeVisible();
  await expect(hint).toHaveCount(0);
});
