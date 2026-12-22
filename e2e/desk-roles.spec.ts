import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/** L05-10: a role without «queue» / «pos» reads the requests but gets no button the server would refuse. */
for (const { role, perms, acts } of [
  { role: 'accountant', perms: ['shift', 'reports', 'money', 'audit', 'search'], acts: false },
  { role: 'barber', perms: ['queue', 'pos', 'search'], acts: true },
]) {
  test(`the ${role} ${acts ? 'can' : 'cannot'} answer requests and sell from the desk`, async ({ context, page }) => {
    const now = new Date().toISOString();
    await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'requests'); }, { id: ID });
    await useFixture(context, 'barber', (name, route) => {
      const replies: Record<string, unknown> = {
        my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: false, state: 'active',
          plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
        shop_entitlements: { features: ['pos', 'queue', 'requests', 'reports'] },
        shop_my_access: { role, perms, chair_id: 'c-1' },
        shop_state: { chairs: [], queue: [] }, shop_dashboard: { bookings: 1, served: 0, sales: { total: 0 } },
        shop_requests: [{ request_id: 'r-1', booking_no: 7, name: 'منى', people: 1, requested_at: now, scheduled_at: null, price: 100, duration_min: 30,
          members: [{ services: ['hair'], price: 100 }], no_shows: 0, visits: 0 }],
        shop_accepted: [{ id: 't-1', group_id: 'g-1', booking_no: 12, no: 3, name: 'كريم', phone: '', services: ['hair'], price: 150, status: 'queued', scheduled_at: null }],
      };
      return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
    });
    await openFixture(page, '/barber');
    const request = page.locator('.req-card');
    const booking = page.locator('.acc-card');
    await expect(request).toContainText('منى');
    await expect(booking).toContainText('كريم');
    const count = acts ? 1 : 0;
    await expect(page.locator('.desk-nav').getByRole('button', { name: 'بيع' })).toHaveCount(count);
    await expect(request.getByRole('button', { name: 'ارفض' })).toHaveCount(count);
    await expect(booking.getByRole('button', { name: 'الغي' })).toHaveCount(count);
    await expect(booking.getByRole('button', { name: 'مجاش' })).toHaveCount(count);
  });
}
