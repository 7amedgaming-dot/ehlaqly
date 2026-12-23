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
      // a full day has more than 24 slots: the evening ones must be offered too
      shop_slots: Array.from({ length: 30 }, (_, i) => ({ at: i ? new Date(Date.parse(slot) + i * 1800000).toISOString() : slot })),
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
  await page.getByText('قواعد الحجز', { exact: true }).click();
  await expect(page.getByText('قبل كده الغياب مش بيتحسب عليه', { exact: false })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/rules-barber.png`, fullPage: true });
  await card.getByRole('button', { name: 'اقترح موعد آخر' }).click();
  await expect(card).toContainText('اختار ميعاد تبعته للزبون');
  await expect(card.locator('.chips').nth(1).getByRole('button')).toHaveCount(30);
  await card.locator('.chips').nth(1).getByRole('button').first().click();   // the slots, after the day chips load
  await expect.poll(() => proposed).toEqual({ p_request: 'req-1', p_at: slot });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

/** Ehlaqly 2.0 decision 9: after the service, «خلص واعمل الفاتورة» opens the sale; «خلص والفاتورة بعدين» only ends the turn. */
test('after the service the desk either opens the invoice or only ends the turn', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  const closed: Record<string, unknown>[] = [];
  let sold = 0;
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'requests'); }, { id: ID });
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'shop_close_ticket') { closed.push(route.request().postDataJSON()); return route.fulfill({ json: null }); }
    if (name === 'pos_sell') { sold++; return route.fulfill({ json: null }); }
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests'] },
      shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
      shop_state: { chairs: [], queue: [] }, shop_requests: [], shop_dashboard: { bookings: 1, served: 0, sales: { total: 0 } },
      shop_desk_info: { name: 'صالون الاختبار', services: [{ key: 'hair', name: 'قص شعر', duration_min: 30, price: 150, offered: true }], barbers: [] },
      shop_accepted: [{ id: 't-1', group_id: 'g-1', booking_no: 12, no: 3, name: 'كريم', phone: '', services: ['hair'], price: 150, status: 'serving', scheduled_at: null }],
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  await page.getByRole('button', { name: 'خلص والفاتورة بعدين' }).click();
  await expect.poll(() => closed.length).toBe(1);
  expect(closed[0]).toEqual({ p_ticket: 't-1', p_outcome: 'checkout' });
  await expect(page.locator('.pos')).toHaveCount(0);
  expect(sold).toBe(0);

  await page.getByRole('button', { name: 'خلص واعمل الفاتورة' }).click();
  await expect.poll(() => closed.length).toBe(2);
  await expect(page.locator('.pos-ticket')).toContainText('كريم');
  expect(sold).toBe(0);
});

/** Ehlaqly 2.0 decision 53: «مجاش» counts against the customer, so it asks first; «لأ، رجوع» records nothing. */
test('marking a no-show asks for a confirmation first', async ({ context, page }) => {
  const closed: Record<string, unknown>[] = [];
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'requests'); }, { id: ID });
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'shop_close_ticket') { closed.push(route.request().postDataJSON()); return route.fulfill({ json: null }); }
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests'] },
      shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
      shop_state: { chairs: [], queue: [] }, shop_requests: [], shop_dashboard: { bookings: 1, served: 0, sales: { total: 0 } },
      shop_desk_info: { name: 'صالون الاختبار', services: [{ key: 'hair', name: 'قص شعر', duration_min: 30, price: 150, offered: true }], barbers: [] },
      shop_accepted: [{ id: 't-1', group_id: 'g-1', booking_no: 12, no: 3, name: 'كريم', phone: '', services: ['hair'], price: 150, status: 'queued', scheduled_at: null }],
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const noShow = page.getByRole('button', { name: 'مجاش', exact: true });
  await noShow.click();
  const ask = page.getByRole('alertdialog');
  await expect(ask).toContainText('تسجّل إن كريم مجاش؟');
  await ask.getByRole('button', { name: 'لأ، رجوع' }).click();
  await expect(ask).toHaveCount(0);
  expect(closed).toHaveLength(0);
  await noShow.click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'مجاش' }).click();
  await expect.poll(() => closed.length).toBe(1);
  expect(closed[0]).toEqual({ p_ticket: 't-1', p_outcome: 'no_show' });
});
