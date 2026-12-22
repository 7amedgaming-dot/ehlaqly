import { expect, test, type Page } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Admin 2.0 §10 / §16: the CRM and the booking log export what the filters show.
const readCsv = async (page: Page) => {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'صدّر CSV' }).click()]);
  const text = await (await download.createReadStream()).toArray().then((parts) => Buffer.concat(parts).toString('utf8'));
  return { name: download.suggestedFilename(), lines: text.split('\r\n') };
};
const perms = ['bookings.read', 'shops.read'];
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('the booking log exports every page of the search, and a failed page gives no file', async ({ context, page }) => {
  // 120 bookings, newest first, served 50 at a time after the cursor like the real function.
  const all = Array.from({ length: 120 }, (_, i) => ({ id: id(999 - i), group_id: null, booking_no: i + 1, no: i + 1, shop: i ? 'صالون النيل' : '=HYPERLINK("x")',
    source: 'app', status: 'done', created_at: new Date(Date.UTC(2026, 11, 10, 22, 0) - i * 60000).toISOString(), scheduled_at: null, barber: 'أحمد', services: ['قص شعر', 'دقن'], wait_min: 5, late: false }));
  const asked: Record<string, unknown>[] = [];
  let failAfter = Infinity;
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms, aal_ok: true } });
    if (name === 'admin_bookings') {
      const args = route.request().postDataJSON(); asked.push(args);
      if (asked.length > failAfter) return route.fulfill({ status: 400, json: { code: 'P0001', message: 'مش مسموح.' } });
      const start = args.p_before_id ? all.findIndex((b) => b.id === args.p_before_id) + 1 : 0;
      return route.fulfill({ json: { items: all.slice(start, start + 50), hasMore: start + 50 < all.length } });
    }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await openFixture(page, '/admin#bookings');
  await page.getByRole('textbox', { name: 'اسم المحل' }).fill('النيل');
  await page.getByRole('button', { name: 'دوّر', exact: true }).click();
  // From the second page the file still starts at the newest booking.
  await page.getByRole('button', { name: 'عرض حجوزات أقدم' }).click();
  await expect(page.getByRole('button', { name: 'أول صفحة' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'صدّر CSV' })).toBeEnabled();
  asked.length = 0;
  const { name, lines } = await readCsv(page);
  expect(name).toMatch(/^ehlaqly-bookings-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(lines).toHaveLength(121);
  expect(new Set(lines).size).toBe(121);
  expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`);
  expect(lines[1]).toContain('2026-12-11 00:00'); // Cairo day, not the UTC one
  expect(asked.map((a) => [a.p_shop, a.p_before_id])).toEqual([['النيل', null], ['النيل', all[49].id], ['النيل', all[99].id]]);
  await expect(page.getByText('اتصدّر ١٢٠ حجز.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);

  let files = 0; page.on('download', () => { files += 1; });
  asked.length = 0; failAfter = 1;
  await page.getByRole('button', { name: 'صدّر CSV' }).click();
  await expect(page.getByText('مش مسموح.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'صدّر CSV' })).toBeEnabled();
  expect(files).toBe(0);
});

test('the CRM exports the filtered shops with the last contact', async ({ context, page }) => {
  const row = { id: id(1), name: 'صالون أ', area: 'المعادي', owner: 'محمد', phone: '01000000001', stage: 'trial', priority: 'high', owner_staff: null, owner_staff_name: 'سارة',
    next_follow_up: '2026-12-25', lost_reason: null, last_note: { kind: 'call', outcome: 'interested', body: 'هيرد, بكرة', at: '2026-12-20T10:00:00Z' } };
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms, aal_ok: true } });
    if (name === 'admin_crm') {
      const items = route.request().postDataJSON().p_due ? [row] : [row, { ...row, id: id(2), name: 'صالون ب', last_note: null, next_follow_up: null }];
      return route.fulfill({ json: { counts: { trial: 2 }, due: 1, items } });
    }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await openFixture(page, '/admin#crm');
  await expect(page.getByText('صالون ب')).toBeVisible();
  expect((await readCsv(page)).lines).toHaveLength(3);
  await page.getByRole('button', { name: /متابعات النهارده/ }).click();
  await expect(page.getByText('صالون ب')).toHaveCount(0);
  const { name, lines } = await readCsv(page);
  expect(name).toMatch(/^ehlaqly-crm-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(lines).toHaveLength(2);
  expect(lines[1]).toBe('صالون أ,المعادي,محمد,01000000001,في التجربة,عالية,2026-12-25,سارة,,2026-12-20,مكالمة,مهتم,"هيرد, بكرة"');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
