import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

test('smart home uses real upcoming and chair state, with responsive layout', async ({ context, page }) => {
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'dash'); }, { id: ID });
  await page.setViewportSize({ width: 375, height: 812 });
  const next = new Date(Date.now() + 20 * 60_000).toISOString();
  const later = new Date(Date.now() + 60 * 60_000).toISOString();
  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 100 }],
      shop_entitlements: { features: ['queue', 'requests', 'pos', 'stock'] },
      shop_my_access: { role: 'owner', perms: ['queue', 'pos'] },
      shop_state: { chairs: [
        { id: 'free', position: 0, barber: 'أحمد', status: 'free' },
        { id: 'break', position: 1, barber: 'محمد', status: 'off', off_reason: 'break' },
        { id: 'off', position: 2, barber: 'علي', status: 'off', off_reason: 'out_of_service' },
      ], queue: [] },
      shop_desk_info: { name: 'صالون الاختبار', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [], shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-12', sales: { invoices: 0, total: 0 }, bookings: 2, served: 1, waiting: 0, requests: 1, free_slots: 3, next_free: null,
        upcoming: [{ id: 'later', name: 'زبون تالي', at: later, scheduled: true, status: 'booked', no: 0, services: [] },
          { id: 'next', name: 'زبون قادم', at: next, scheduled: true, status: 'booked', no: 0, services: [] }],
        low_stock: [{ id: 'item', name: 'شامبو', stock: 1, kind: 'product' }] },
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const home = page.locator('[data-smart-home]');
  await expect(home.getByRole('region', { name: 'ملخص النهارده' })).toBeVisible();
  const nextCard = home.getByRole('region', { name: 'الزبون القادم' });
  await expect(nextCard.getByText('زبون قادم', { exact: true })).toBeVisible();
  await expect(home.getByRole('region', { name: 'باقي المواعيد' }).getByText('زبون تالي', { exact: true })).toBeVisible();
  await expect(home.getByText('زبون قادم', { exact: true })).toHaveCount(1);
  const chairs = home.getByRole('region', { name: 'الكراسي', exact: true });
  await expect(chairs.getByText('استراحة', { exact: true })).toBeVisible();
  await expect(chairs.getByText('خارج الخدمة', { exact: true })).toBeVisible();
  await expect(home.getByRole('region', { name: 'محتاج اهتمامك' }).getByText(/شامبو/)).toBeVisible();
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await home.evaluate(el => el.getBoundingClientRect().right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await nextCard.getByRole('button', { name: 'الحجوزات المؤكدة' }).click();
  await expect(page.getByRole('heading', { name: /طلبات جديدة/ })).toBeVisible();
});
