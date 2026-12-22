import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

const ID = 'b0000000-0000-0000-0000-000000000001';

// Booking Rules V4 2.3: a customer marked as a no-show can object once; the team decides from the booking log.
test('a customer objects to a no-show from his bookings', async ({ context, page }) => {
  let sent: unknown;
  await useFixture(context, 'customer', (name, route) => {
    if (name === 'my_bookings') return route.fulfill({ json: [{ request_id: ID, booking_no: 12, shop: 'صالون سيد', shop_code: 1001, slug: 'sayed', area: 'شبرا', people: 1, status: 'no_show', tab: 'cancelled',
      numbers: [], services: [['hair']], styles: [null], barber: null, price: 100, scheduled_at: '2026-12-20T15:00:00Z', requested_at: '2026-12-20T10:00:00Z', finished_at: null, reject_reason: null }] });
    if (name === 'my_no_show_objection') return route.fulfill({ json: 'can' });
    if (name === 'no_show_object') { sent = route.request().postDataJSON(); return route.fulfill({ json: null }); }
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await openFixture(page, '/bookings');
  await page.getByRole('button', { name: 'الغياب ده مش صح؟ اعترض' }).click();
  const form = page.getByRole('form', { name: 'اعتراض على الغياب' });
  // no reason, nothing is sent
  await form.getByRole('button', { name: 'ابعت الاعتراض' }).click();
  expect(sent).toBeUndefined();
  await form.getByLabel('إيه اللي حصل؟').selectOption('came');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/objection-form-320.png` });
  await form.getByRole('button', { name: 'ابعت الاعتراض' }).click();
  await expect(page.getByText('اعتراضك وصل وبنراجعه.')).toBeVisible();
  expect(sent).toEqual({ p_booking: ID, p_reason: 'came' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

const item = { id: ID, reason: 'came', created_at: '2026-12-21T10:00:00Z', accepted: null, decided_by: null, shop: 'صالون الأسطى عبد الرحمن الكبير', shop_code: 1001, customer: 'عمر', people: 2,
  booking_no: 12, scheduled_at: '2026-12-20T15:00:00Z', booked_at: '2026-12-20T10:00:00Z', missed_at: '2026-12-20T14:50:00Z', actor: 'shop', early: true, arrived: true, other_missed: 1 };

for (const role of ['decides', 'reads']) test(`the team ${role} an objection`, async ({ context, page }) => {
  let sent: unknown;
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: role === 'decides' ? ['bookings.read', 'moderation'] : ['bookings.read'], aal_ok: true } });
    if (name === 'admin_no_show_objections') return route.fulfill({ json: { open: sent ? 0 : 1, items: [sent ? { ...item, accepted: true, decided_by: 'منى' } : item] } });
    if (name === 'admin_no_show_decide') { sent = route.request().postDataJSON(); return route.fulfill({ json: null }); }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin#bookings');
  const box = page.getByRole('region', { name: 'اعتراضات على الغياب' });
  await expect(box).toContainText('أنا جيت المحل');
  await expect(box).toContainText('المحل سجّل الغياب');
  await expect(box).toContainText('الزبون كان مسجّل إنه وصل.');
  if (role === 'reads') { await expect(box.getByRole('button')).toHaveCount(0); return; }
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const cut = await box.evaluate((el) => { const b = el.getBoundingClientRect();
      return [...el.querySelectorAll('button, span, b')].filter((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && (r.left < b.left - 1 || r.right > b.right + 1); }).map((x) => x.textContent); });
    expect(cut).toEqual([]);
    if (process.env.SHOTS) await box.screenshot({ path: `${process.env.SHOTS}/objections-${width}.png` });
  }
  await box.getByRole('button', { name: 'اقبل' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'اقبل' }).click();
  await expect(box).toContainText('مفيش اعتراضات مستنية.');
  expect(sent).toEqual({ p_booking: ID, p_accept: true });
});
