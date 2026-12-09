import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/** Ehlaqly 2.0 «طلب حجز جديد»: name and booking number, time, services, people, and accept / reject / suggest another time. */
test('a new booking request shows everything and offers another time in one tap', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  const slot = '2026-12-09T13:00:00+00:00';
  let proposed: Record<string, unknown> | undefined;
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'requests'); }, { id: ID });
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'shop_propose_time') { proposed = route.request().postDataJSON(); return route.fulfill({ json: {} }); }
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests'] },
      shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
      shop_state: { chairs: [], queue: [] }, shop_accepted: [], shop_dashboard: { bookings: 1, served: 0, sales: { total: 0 } },
      shop_requests: [{
        request_id: 'req-1', booking_no: 57, name: 'أحمد', people: 2, requested_at: new Date().toISOString(), scheduled_at: '2026-12-09T12:00:00+00:00',
        price: 250, duration_min: 60, members: [{ services: ['hair'], price: 150 }, { services: ['beard'], price: 100 }], no_shows: 0, visits: 0,
      }],
      shop_slots: [{ at: slot }],
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const card = page.locator('.req-card').first();
  await expect(card).toContainText('أحمد');
  await expect(card).toContainText(/رقم الحجز\s*(57|٥٧)/);
  await expect(card.locator('.appt')).toContainText('ميعاد:');
  await expect(card).toContainText(/عدد الأشخاص: (2|٢)/);
  await expect(card.getByRole('button', { name: 'اقبل' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'ارفض' })).toBeVisible();
  await card.getByRole('button', { name: 'اقترح موعد آخر' }).click();
  await expect(card).toContainText('اختار ميعاد تبعته للزبون');
  await card.locator('.chips').nth(1).getByRole('button').first().click();   // the slots, after the day chips load
  await expect.poll(() => proposed).toEqual({ p_request: 'req-1', p_at: slot });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
