import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/** Ehlaqly 2.0 «ملخص اليوم»: the owner's day net on a dark card, the day's money lines, and «تقفيل اليوم». */
test('the owner sees the day summary and goes to close the day', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'accounts'); }, { id: ID });
  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests', 'accounts', 'reports', 'money', 'staff', 'stock', 'customers'] },
      shop_my_access: { role: 'owner', perms: ['pos', 'queue', 'shift'] },
      acc_overview: {
        owner: true, tier: 2, settings: { tax_pct: 0, service_pct: 0, decimals: 0, receipt_header: '', hide_cards: [] },
        accounts: [{ id: 'a1', name: 'كاش', kind: 'cash', active: true, balance: 0 }], categories: [],
        today: { sales: 1500, invoices: 9, expenses: 200 },
        shift: { id: 's1', opened_at: new Date().toISOString(), opening_cash: 100, closed_at: null, expected_cash: null, counted_cash: null, diff: null, note: '' },
        recurring: [], supplier_due: 0, low_stock: 0,
      },
      acc_report: { summary: { sales: 1500, cogs: 120, goods_cost: 120, gross: 1380, expenses: 200, expenses_pending: 0, staff: 300, net: 880, received: 1500, tips: 0, debts: 0 } },
      acc_day_report: { day: '2026-12-08', shop: 'صالون الاختبار', invoices: 9, sales: 1500, discounts: 0, voided: 0,
        by_pay: { cash: 1000, instapay: 300, vodafone_cash: 200 }, by_barber: [], expenses: 200, shifts: [],
        bookings: { done: 0, no_show: 0, cancelled: 0 }, open_items: { live: 0, unbilled: 0, open_shift: true } },
      acc_shift_report: { expected_now: 1100, sales: 1500, invoices: 9 },
      acc_shift_history: [],
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const sum = page.locator('.day-sum');
  await expect(sum.locator('.day-net')).toContainText('صافي نتيجة اليوم');
  await expect(sum.locator('.day-net b')).toHaveText(/^(880|٨٨٠)/);
  const value = (label: string) => sum.locator('.between', { hasText: label }).locator('b');
  await expect(value('المبيعات')).toHaveText(/1,500|١٬٥٠٠/);
  await expect(value('مستحقات العمال')).toHaveText(/^(300|٣٠٠)/);
  await expect(value('عدد الزباين')).toHaveText(/^(9|٩)$/);
  await expect(value('التحصيل النقدي')).toHaveText(/1,000|١٬٠٠٠/);
  await expect(value('التحويلات')).toHaveText(/^(500|٥٠٠)/);
  await sum.getByRole('button', { name: 'تقفيل اليوم' }).click();
  await expect(page.locator('#shift-counted')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
