import { expect, test, type BrowserContext } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';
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
  await page.getByRole('button', { name: 'اسأل حمادة' }).click();
  const chat = page.getByRole('dialog', { name: 'حمادة' });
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
  await expect(page.getByRole('button', { name: 'اسأل حمادة' })).toHaveCount(0);
});

test('a failed question goes back to the box', async ({ context, page }) => {
  await useAdmin(context, on);
  await context.route('**/api/ai/chat', (route) => route.fulfill({ status: 503, json: { error: 'حمادة مشغول دلوقتي. جرّب كمان شوية.' } }));
  await openFixture(page, '/admin#home');
  await page.getByRole('button', { name: 'اسأل حمادة' }).click();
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
  await expect(page.getByRole('heading', { name: 'حجوزاتي' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'اسأل حمادة' })).toHaveCount(0);   // he floats only in the account
  await page.getByRole('link', { name: 'حسابي' }).click();
  await page.getByRole('button', { name: 'محتاج مساعدة؟' }).click();
  if (process.env.SHOTS) await page.waitForTimeout(900).then(() => page.screenshot({ path: `${process.env.SHOTS}/account-customer.png` }));
  await page.locator('.help-panel').getByRole('button', { name: 'اسأل حمادة' }).click();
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
  // the conversation is still there after closing and opening from the floating button
  await page.keyboard.press('Escape');
  await page.locator('.ai-fab').click();
  await expect(page.getByText('راجع المصروف وأكد.')).toBeVisible();
});

test('the barber finds him under «المزيد» only', async ({ context, page }) => {
  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      app_flags: { ai_barber: { on: true } },
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests', 'reports'] }, shop_my_access: { role: 'owner', perms: ['pos', 'queue', 'shift'] },
      shop_state: { chairs: [], queue: [] }, shop_dashboard: { bookings: 1, served: 0, sales: { total: 0 } },
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixture(page, '/barber');
  const more = page.locator('.desk-nav').getByRole('button', { name: 'المزيد' });
  await expect(more).toBeVisible();
  await expect(page.locator('.ai-fab')).toHaveCount(0);
  await more.click();
  await expect(page.locator('.ai-fab')).toBeVisible();
  if (process.env.SHOTS) await page.waitForTimeout(900).then(() => page.screenshot({ path: `${process.env.SHOTS}/more-barber.png` }));
  await page.locator('.ai-fab').click();
  await expect(page.getByRole('dialog', { name: 'حمادة' })).toBeVisible();
});

test('the admin finds him in the settings and on every admin section', async ({ context, page }) => {
  await useAdmin(context, on);
  await openFixture(page, '/settings');
  await expect(page.locator('.ai-fab')).toBeVisible();
  for (const section of ['home', 'security']) {
    await openFixture(page, `/admin#${section}`);
    await expect(page.locator('.ai-fab')).toBeVisible();
  }
});

for (const width of [320, 1280]) test(`a saved chat opens again, carries on, and is deleted only after a yes (${width}px)`, async ({ context, page }) => {
  let chats = [{ id: 'c1', title: 'كام محل اشترك معانا الشهر ده وكام واحد فيهم دفع الاشتراك؟', at: '2026-12-24T10:00:00Z' }, { id: 'c2', title: 'كام حجز اتلغى؟', at: '2026-12-23T10:00:00Z' }];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'app_flags') return route.fulfill({ json: on });
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['stats'], aal_ok: true } });
    if (name === 'ai_chats_mine') return route.fulfill({ json: chats });
    if (name === 'ai_chat_open') return route.fulfill({ json: [{ role: 'user', content: 'كام حجز اتلغى؟' }, { role: 'assistant', content: '4 حجوزات.', more: { ...answer, reply: '4 حجوزات.' } }] });
    if (name === 'ai_chat_delete') { const id = route.request().postDataJSON().p_chat; chats = chats.filter((c) => c.id !== id); return route.fulfill({ json: null }); }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  const asked: { chat: string | null; messages: unknown[] }[] = [];
  await context.route('**/api/ai/chat', async (route) => { asked.push(route.request().postDataJSON()); await route.fulfill({ json: { ...answer, chat: 'c2' } }); });
  await page.setViewportSize({ width, height: 800 });
  await openFixture(page, '/admin#home');
  await page.locator('.ai-fab').click();
  const chat = page.getByRole('dialog', { name: 'حمادة' });
  await chat.getByRole('button', { name: 'المحادثات السابقة' }).click();
  await expect(chat.getByText('كام محل اشترك')).toBeVisible();
  if (process.env.SHOTS) await page.waitForTimeout(600).then(() => page.screenshot({ path: `${process.env.SHOTS}/ai-past-${width}.png` }));
  expect(await chat.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await chat.getByRole('button', { name: /^كام حجز اتلغى/ }).click();
  await expect(chat.getByText('4 حجوزات.')).toBeVisible();
  await expect(chat.getByText('32,600 ج')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ai-past-open-${width}.png` });
  await chat.getByRole('textbox').fill('وكام اترفض؟');
  await chat.getByRole('button', { name: 'ابعت', exact: true }).click();
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toMatchObject({ chat: 'c2' }); expect(asked[0].messages).toHaveLength(3);
  await expect(chat.getByText('الشهر ده أحسن من اللي فات.')).toBeVisible();
  await chat.getByRole('button', { name: 'المحادثات السابقة' }).click();
  await chat.getByRole('button', { name: 'امسح المحادثة: كام حجز اتلغى؟' }).click();
  const sure = page.getByRole('alertdialog');
  await sure.getByRole('button', { name: 'لأ، رجوع' }).click();
  expect(chats).toHaveLength(2);
  await chat.getByRole('button', { name: 'امسح المحادثة: كام حجز اتلغى؟' }).click();
  await sure.getByRole('button', { name: 'امسح', exact: true }).click();
  await expect(chat.getByText('كام حجز اتلغى؟')).toHaveCount(0);
  expect(chats.map((c) => c.id)).toEqual(['c1']);
  await chat.getByRole('button', { name: 'المحادثات السابقة' }).click();   // the deleted chat was the open one
  await expect(chat.getByText('أهلاً بيك، أنا حمادة')).toBeVisible();
});

for (const view of ['barber', 'customer'] as const) test(`the admin tries the ${view}'s assistant from the preview, and nothing is saved`, async ({ context, page }) => {
  const calls: string[] = [], asked: { role: string; preview: boolean }[] = [];
  await useFixture(context, 'admin', (name, route) => {
    calls.push(name);
    if (name === 'app_flags') return route.fulfill({ json: { ai_admin: { on: true } } });
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['stats'], aal_ok: true } });
    if (name === 'plans_public') return route.fulfill({ json: [{ key: 'pro', name: 'Pro', mode: 'system', tier: 2, features: ['requests', 'pos', 'queue', 'accounts', 'reports'] }] });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await context.route('**/api/ai/chat', async (route) => { asked.push(route.request().postDataJSON()); await route.fulfill({ json: { ...answer, actions: view === 'barber' ? [{ kind: 'expense', shop: 'demo', category: 'power', categoryName: 'كهرباء', amount: 500, note: '' }] : [] } }); });
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixture(page, `/admin/preview/${view}`);
  await page.locator('.ai-fab').click();
  const chat = page.getByRole('dialog', { name: 'حمادة' });
  await expect(chat.getByText('تجربة للأدمن بس')).toBeVisible();
  await expect(chat.getByRole('button', { name: 'المحادثات السابقة' })).toHaveCount(0);
  await chat.getByRole('textbox').fill('سؤال');
  await chat.getByRole('button', { name: 'ابعت', exact: true }).click();
  await expect(chat.getByText('32,600 ج')).toBeVisible();
  expect(asked[0]).toMatchObject({ role: view, preview: true });
  await expect(chat.getByText('أرقام تجريبية', { exact: true })).toHaveCount(view === 'barber' ? 1 : 0);
  if (view === 'barber') await expect(chat.getByRole('button', { name: 'سجّل' })).toBeDisabled();
  if (process.env.SHOTS) await page.waitForTimeout(600).then(() => page.screenshot({ path: `${process.env.SHOTS}/ai-try-${view}.png` }));
  expect(calls.filter((x) => x.startsWith('ai_chat') || x === 'acc_expense_add')).toEqual([]);
});

test('a ready answer shows him thinking first, and the daily limit says when to come back', async ({ context, page }) => {
  await useFixture(context, 'customer', (name, route) => { if (name === 'app_flags') return route.fulfill({ json: on }); });
  const limit = 'خلصت أسئلتك الـ3 النهارده، ومقدرش أساعدك في السؤال ده دلوقتي. كمّل بعد الساعة 12 بالليل. الأسئلة المعروفة عن احلقلي لسه بجاوب عليها.';
  await context.route('**/api/ai/chat', (route) => {
    const q = route.request().postDataJSON().messages.at(-1).content as string;
    return q.includes('أحجز') ? route.fulfill({ json: { reply: 'افتح المحل اللي يعجبك ودوس «احجز دورك دلوقتي». اختار الخدمات، وبعدها أقرب دور أو يوم وساعة، وراجع السعر وابعت الطلب. أول ما المحل يقبل بيوصلك إشعار.',
      cards: [], links: [{ label: 'دوّر على حلاق', href: '/explore' }], actions: [], followups: ['الحجز بفلوس؟', 'ادفع ازاي؟'], saved: true } })
      : route.fulfill({ status: 429, json: { error: limit } });
  });
  await page.setViewportSize({ width: 390, height: 800 });
  await openFixture(page, '/account');
  await page.getByRole('button', { name: 'اسأل حمادة' }).first().click();
  const chat = page.getByRole('dialog', { name: 'حمادة' });
  await chat.getByRole('button', { name: 'إزاي أحجز ميعاد؟' }).click();
  await expect(chat.getByText('حمادة بيفكر...')).toBeVisible();
  if (process.env.SHOTS) await page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/saved-1.png` }));
  await expect(chat.getByRole('link', { name: 'دوّر على حلاق' })).toBeVisible();
  if (process.env.SHOTS) await page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/saved-2.png` }));
  await chat.getByRole('textbox').fill('إيه القصة اللي تليق على وشي؟');
  await chat.getByRole('button', { name: 'ابعت', exact: true }).click();
  await expect(chat.getByRole('alert')).toContainText('بعد الساعة 12 بالليل');
  if (process.env.SHOTS) await page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/saved-3.png` }));
});
