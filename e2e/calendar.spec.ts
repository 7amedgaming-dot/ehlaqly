import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/** Ehlaqly 2.0 decision 33: the desk calendar shows booked and free times for the day and the week. */
test('the calendar lists bookings and free half hours by day and week', async ({ context, page }) => {
  const asked: string[] = [];
  const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);   // Cairo day
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'log'); }, { id: ID });
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'shop_slots') {
      const d = route.request().postDataJSON().p_day as string;
      asked.push(d);
      return route.fulfill({ json: d === today ? [{ at: `${d}T08:00:00Z` }, { at: `${d}T08:30:00Z` }] : [] });
    }
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['queue', 'requests'] },
      shop_my_access: { role: 'owner', perms: ['queue'] },
      shop_request_history: { rows: [], hasMore: false, services: [], barbers: [] },
      shop_calendar: [{ request_id: 'r-1', at: `${today}T09:00:00Z`, name: 'حازم', people: 1, price: 100, status: 'booked' }],
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  await page.getByRole('tab', { name: 'تقويم' }).click();
  await expect(page.getByText('حازم')).toBeVisible();
  await expect(page.locator('.cal-free')).toHaveCount(1);
  await expect.poll(() => new Set(asked).size).toBe(7);   // the week asks each of its days
  await page.getByRole('button', { name: 'يوم', exact: true }).click();
  await expect(page.locator('.cal-free')).toHaveCount(1);
  await page.getByRole('button', { name: 'شهر', exact: true }).click();
  await expect(page.locator('.cal-free')).toHaveCount(0);   // a month lists bookings only
});
