import { expect, test } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { ID, openFixture, useFixture } from './fixtures';

// Admin 4.0 4.5ب: the rating opens only when the database says so, and the admin sees it and the grouped areas.
test('a customer rates the support after the ticket is closed', async ({ context, page }) => {
  let sent: Record<string, unknown> | null = null, canRate = false;
  const ticket = { id: ID, subject: 'مشكلة في الحجز', status: 'resolved', updated_at: '2026-12-24T10:00:00Z' };
  await useFixture(context, 'customer', (name, route) => {
    if (name === 'support_ticket_list') return route.fulfill({ json: { items: [ticket], hasMore: false } });
    if (name === 'support_ticket_read') return route.fulfill({ json: { ...ticket, messages: [{ id: ID, body: 'اتحلت', from_staff: true, created_at: ticket.updated_at }], rating: null, can_rate: canRate } });
    if (name === 'support_ticket_rate') { sent = route.request().postDataJSON(); return route.fulfill({ status: 204 }); }
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await openFixture(page, '/account');
  await page.getByRole('button', { name: 'محتاج مساعدة؟', exact: true }).click();
  await page.getByRole('button', { name: 'طلبات الدعم', exact: true }).click();
  const open = () => page.getByRole('button', { name: /مشكلة في الحجز/ }).click();
  await open();
  await expect(page.getByText('اتحلت')).toBeVisible();
  await expect(page.getByRole('radiogroup')).toHaveCount(0);
  canRate = true;
  await page.getByRole('button', { name: 'ارجع للطلبات' }).click();
  await open();
  const send = page.getByRole('button', { name: 'ابعت التقييم' });
  await expect(send).toBeDisabled();
  await page.locator('.rating-star').nth(3).click();
  expect(await page.locator('.rate-card').evaluate((el) => { const pad = parseFloat(getComputedStyle(el).paddingLeft), box = el.getBoundingClientRect();
    return [...el.querySelectorAll('.star-pick, .rating-star, .btn')].every((x) => { const r = x.getBoundingClientRect(); return r.left >= box.left + pad - 1 && r.right <= box.right - pad + 1; }); })).toBe(true);
  if (process.env.SHOTS) await page.locator('.rate-card').screenshot({ path: `${process.env.SHOTS}/support-rate.png` });
  await send.click();
  await expect(page.getByText('شكرًا، تقييمك وصل.')).toBeVisible();
  expect(sent).toEqual({ p_ticket: ID, p_rating: 4 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('the admin sees the satisfaction and the customers by area', async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['shops.read', 'support.tickets'], aal_ok: true } });
    if (name === 'admin_support_report') return route.fulfill({ json: { opened: 9, resolved: 7, first_response_min: 12, resolution_hours: 3, waiting_first_reply: 0, rated: 6, rating_avg: 4.5, by_category: {} } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin#help');
  await expect(page.locator('[data-kpi="rating"]')).toContainText('4.5');
  await expect(page.locator('[data-kpi="rating"]')).toContainText('رضا العملاء من 5 (٦ تقييم)');
  await openFixture(page, '/admin#map');
  await page.reload();
  const areas = page.getByRole('region', { name: 'الزباين بالمنطقة' });
  await expect(areas.getByRole('row').nth(1)).toContainText('القاهرة · المعادي');
  await expect(areas.getByRole('row').nth(1)).toContainText('٤٢');
  await expect(areas.getByRole('row').nth(2)).toContainText('أقل من 5');
  await expect(areas.getByRole('row').nth(3)).toContainText('مش متحدد');
  if (process.env.SHOTS) await areas.screenshot({ path: `${process.env.SHOTS}/areas.png` });
});
