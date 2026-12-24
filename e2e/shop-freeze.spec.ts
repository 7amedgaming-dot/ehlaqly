import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';

// AC-05: the owner of a frozen shop sees why, and either brings it back or asks the team for a review.
const ID = '00000000-0000-4000-8000-0000000000f5';
for (const [kind, width] of [['quiet', 320], ['reply', 1280]] as const) test(`a frozen shop on the desk: ${kind} (${width}px)`, async ({ context, page }) => {
  let done = false;
  const sent: [string, unknown][] = [];
  await page.setViewportSize({ width, height: 900 });
  await context.addInitScript((id) => localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'dash'), ID);
  await useFixture(context, 'barber', (name, route) => {
    if (name.startsWith('shop_freeze_')) { sent.push([name, route.request().postDataJSON()]); done = true; return route.fulfill({ status: 204 }); }
    const freeze = kind === 'quiet' ? { kind, can_lift: true, appeal: null, days: 15 } : { kind, can_lift: false, appeal: done ? 'النت كان فاصل' : null, asked: 20, missed: 13 };
    const gone = kind === 'quiet' && done;
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'frozen', name: 'صالون التجربة', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 100 }],
      shop_entitlements: { features: ['queue', 'requests', 'pos'] }, shop_my_access: { role: 'owner', perms: ['queue', 'pos'] },
      shop_state: { chairs: [], queue: [] }, shop_requests: [], shop_accepted: [], shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
      shop_desk_info: { name: 'صالون التجربة', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_dashboard: { day: '2026-12-13', sales: { invoices: 0, total: 0 }, bookings: 0, served: 0, waiting: 0, requests: 0, free_slots: 0, next_free: null, upcoming: [], low_stock: [] },
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null,
      shop_home_status: { visible: gone, hidden_reasons: gone ? [] : ['frozen'], sub: null, hide: [], order: [], freeze: gone ? null : freeze },
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const note = page.getByRole('status').filter({ hasText: 'المحل متوقف مؤقتًا' });
  await expect(note).toContainText('حجوزاتك واشتراكك زي ما هم');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.waitForTimeout(1000).then(() => page.screenshot({ path: `${process.env.SHOTS}/desk-${kind}.png` }));
  if (kind === 'quiet') {
    await note.getByRole('button', { name: 'أنا موجود، رجّع المحل' }).click();
    await expect(note).toHaveCount(0);
    expect(sent).toEqual([['shop_freeze_lift', { p_shop: ID }]]);
  } else {
    await note.getByRole('button', { name: 'اطلب مراجعة' }).click();
    const ask = page.getByRole('alertdialog');
    await ask.getByRole('textbox').fill('النت كان فاصل');
    await ask.getByRole('button', { name: 'ابعت' }).click();
    await expect(note).toContainText('إدارة احلقلي بتراجعه');
    expect(sent).toEqual([['shop_freeze_appeal', { p_shop: ID, p_text: 'النت كان فاصل' }]]);
  }
});
