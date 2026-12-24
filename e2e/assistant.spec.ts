import { expect, test, type BrowserContext } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// Ehlaqly AI: the button, the chat, the live numbers beside the answer, and a change that waits for a press. The model is a fake reply.
const on = { ai_admin: { on: true }, ai_customer: { on: true } };
const answer = { reply: 'الشهر ده أحسن من اللي فات.\n- المحلات زادت.', cards: [{ title: 'أداء المنصة', period: '2026-12-01 → 2026-12-24', rows: [['محلات جديدة', '86'], ['اشتراكات محصّلة', '32,600 ج']] }],
  links: [{ label: 'لوحة المعلومات', href: '/admin#home' }], actions: [], followups: ['مين مسؤول المبيعات الأنشط؟'] };

function useAdmin(context: BrowserContext, flags: object) {
  return useFixture(context, 'admin', (name, route) => {
    if (name === 'app_flags') return route.fulfill({ json: flags });
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['stats'], aal_ok: true } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
}

for (const width of [320, 1280]) test(`the admin asks and gets an answer with live numbers (${width}px)`, async ({ context, page }) => {
  await useAdmin(context, on);
  const asked: { role: string; messages: { role: string; content: string }[] }[] = [];
  await context.route('**/api/ai/chat', async (route) => { asked.push(route.request().postDataJSON()); await route.fulfill({ json: answer }); });
  await page.setViewportSize({ width, height: 800 });
  await openFixture(page, '/admin#home');
  await page.getByRole('button', { name: 'اسأل Ehlaqly AI' }).click();
  const chat = page.getByRole('dialog', { name: 'Ehlaqly AI' });
  await chat.getByRole('button', { name: 'اعملي تقرير أداء المشروع الشهر ده' }).click();
  await expect(chat.getByText('الشهر ده أحسن من اللي فات.')).toBeVisible();
  const box = await chat.getByRole('textbox').boundingBox();
  expect(box!.width).toBeGreaterThan(150);   // the send button must not squeeze the question box
  await expect(chat.getByText('32,600 ج')).toBeVisible();
  await chat.getByRole('button', { name: 'مين مسؤول المبيعات الأنشط؟' }).click();
  await expect.poll(() => asked.length).toBe(2);
  expect(asked[1].role).toBe('admin');
  expect(asked[1].messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);   // it remembers the conversation
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.waitForTimeout(600).then(() => page.screenshot({ path: `${process.env.SHOTS}/ai-admin-${width}.png` }));
  await page.keyboard.press('Escape');
  await expect(chat).toHaveCount(0);
});

test('no button while the switch is off', async ({ context, page }) => {
  await useAdmin(context, { ai_customer: { on: true } });
  await openFixture(page, '/admin#home');
  await expect(page.getByRole('navigation', { name: 'أقسام الإدارة' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'اسأل Ehlaqly AI' })).toHaveCount(0);
});

test('a failed question goes back to the box', async ({ context, page }) => {
  await useAdmin(context, on);
  await context.route('**/api/ai/chat', (route) => route.fulfill({ status: 503, json: { error: 'المساعد الذكي مشغول دلوقتي. جرّب كمان شوية.' } }));
  await openFixture(page, '/admin#home');
  await page.getByRole('button', { name: 'اسأل Ehlaqly AI' }).click();
  await page.getByRole('textbox', { name: 'اكتب سؤالك...' }).fill('كام محل؟');
  await page.getByRole('button', { name: 'ابعت', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'مشغول' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'اكتب سؤالك...' })).toHaveValue('كام محل؟');
});

test('an expense is saved only after «سجّل», and only once', async ({ context, page }) => {
  const saved: unknown[] = [];
  await useFixture(context, 'customer', (name, route) => {
    if (name === 'app_flags') return route.fulfill({ json: on });
    if (name === 'acc_expense_add') { saved.push(route.request().postDataJSON()); return route.fulfill({ json: 'id' }); }
  });
  await context.route('**/api/ai/chat', (route) => route.fulfill({ json: { reply: 'راجع المصروف وأكد.', cards: [], links: [], followups: [],
    actions: [{ kind: 'expense', shop: 'shop-1', category: 'power', categoryName: 'كهرباء', amount: 500, note: '' }] } }));
  await page.setViewportSize({ width: 390, height: 800 });
  await openFixture(page, '/bookings');
  await page.getByRole('button', { name: 'اسأل Ehlaqly AI' }).click();
  await page.getByRole('textbox', { name: 'اكتب سؤالك...' }).fill('سجل مصروف كهرباء 500 جنيه');
  await page.getByRole('button', { name: 'ابعت', exact: true }).click();
  const card = page.getByRole('group', { name: 'تسجيل مصروف' });
  await expect(card.getByText('500')).toBeVisible();
  expect(saved).toEqual([]);
  if (process.env.SHOTS) await page.waitForTimeout(600).then(() => page.screenshot({ path: `${process.env.SHOTS}/ai-expense.png` }));
  await card.getByRole('button', { name: 'سجّل' }).click();
  await expect(card.getByText('اتسجل.')).toBeVisible();
  expect(saved).toEqual([{ p_shop: 'shop-1', p_category: 'power', p_amount: 500, p_note: '' }]);
  await expect(card.getByRole('button', { name: 'سجّل' })).toHaveCount(0);
});
