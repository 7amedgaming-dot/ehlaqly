import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';

// A3.5 (owner 2026-12-15): the admin adds a shop in the barber's name; the barber links it after proving his phone.
const GOVS = [{ code: 'cairo', name: 'القاهرة', name_en: 'Cairo', lat: 30.0444, lng: 31.2357 }];
const CITIES = [{ id: 4, governorate: 'cairo', name: 'وسط البلد', lat: 30.0478, lng: 31.24 }];

test('the admin saves a shop for a barber by phone, sees it waiting and can cancel it', async ({ context, page }) => {
  let sent: Record<string, unknown> | undefined;
  const drafts: Record<string, unknown>[] = [];
  let cancelled: unknown, invited: unknown;
  const tries: unknown[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['shops.read', 'shops.assist', 'plans.edit'], aal_ok: true } });
    if (name === 'eg_governorates') return route.fulfill({ json: GOVS });
    if (name === 'eg_cities') return route.fulfill({ json: CITIES });
    if (name === 'admin_plans') return route.fulfill({ json: [{ key: 'start', name: 'الأساسي' }, { key: 'pro', name: 'الاحترافي' }] });
    if (name === 'admin_shop_drafts') return route.fulfill({ json: drafts });
    if (name === 'admin_shop_draft_create') {
      sent = route.request().postDataJSON(); tries.push(sent!.p_confirm);
      if (!sent!.p_confirm) return route.fulfill({ status: 400, json: { code: 'P0001', hint: 'confirm_needed', message: 'فيه محل شبهه متسجل: صالون سيد (1042). لو ده محل تاني، سجّله برضه.' } });
      drafts.push({ id: 'd1', owner_name: sent!.p_owner_name, owner_phone: '+201035511111', shop_name: sent!.p_shop_name, area: sent!.p_area,
        plan: sent!.p_plan, note: '', created_at: '2026-12-15T10:00:00Z', by: 'الأدمن', state: 'open', claimed_shop_id: null, consent_via: sent!.p_consent, invited_at: null });
      return route.fulfill({ json: 'd1' });
    }
    if (name === 'admin_assisted_stats') return route.fulfill({ json: { shops: { all: 12, assisted: 5 }, staff: [{ name: 'مندوب المبيعات في القاهرة الكبرى', saved: 9, invited: 8, claimed: 5, live: 4, paying: 1 }] } });
    if (name === 'admin_shop_draft_invite') { invited = route.request().postDataJSON(); drafts[0].invited_at = new Date().toISOString(); drafts[0].invite_expires_at = new Date(Date.now() + 6e8).toISOString();
      return route.fulfill({ json: { token: 'a'.repeat(32), expires_at: drafts[0].invite_expires_at } }); }
    if (name === 'admin_shop_draft_cancel') { cancelled = route.request().postDataJSON(); drafts[0].state = 'cancelled'; return route.fulfill({ json: null }); }
  });
  await page.setViewportSize({ width: 375, height: 900 });
  await openFixture(page, '/admin#shops');
  const box = page.getByRole('region', { name: 'محلات مستنية أصحابها' });
  await expect(box).toContainText('مفيش محلات مستنية.');
  await box.getByRole('button', { name: 'ضيف محل لحلاق' }).click();
  await box.getByLabel('اسم الحلاق').fill('عم سيد');
  await box.getByLabel('موبايل الحلاق').fill('٠١٠٣٥٥١١١١١');
  await box.getByLabel('اسم المحل').fill('صالون سيد');
  await box.getByLabel('عنوان المحل').fill('شارع شبرا قدام المحطة');
  await box.getByLabel('المحافظة').selectOption('cairo');
  await box.getByLabel('المدينة').selectOption('4');
  await box.getByLabel('المكان: لينك جوجل ماب أو الإحداثيات').fill('https://www.google.com/maps/place/x/@30.0712,31.2451,17z');
  await box.getByLabel('الباقة').selectOption('pro');
  // no consent, nothing is sent
  await box.getByRole('button', { name: 'سجّل المحل' }).click();
  expect(tries).toEqual([]);
  await box.getByLabel('صاحب المحل وافق إزاي؟').selectOption('call');
  await box.getByRole('button', { name: 'سجّل المحل' }).click();
  // a look-alike shop asks before saving
  const ask = page.getByRole('alertdialog');
  await expect(ask).toContainText('صالون سيد');
  await ask.getByRole('button', { name: 'ده محل تاني، سجّله' }).click();
  await expect(box.getByRole('status')).toContainText('صالون سيد');
  expect(sent).toMatchObject({ p_owner_name: 'عم سيد', p_owner_phone: '01035511111', p_shop_name: 'صالون سيد', p_city: 4,
    p_area: 'شارع شبرا قدام المحطة', p_plan: 'pro', p_consent: 'call' });
  expect(tries).toEqual([false, true]);
  // The map may move the pin once it loads; the link's place is what was typed.
  expect(Math.abs(Number(sent!.p_lat) - 30.0712)).toBeLessThan(0.01);
  await expect(box.locator('[data-draft="open"]')).toContainText('مستني الحلاق');
  await expect(box.locator('[data-draft="open"]')).toContainText('الموافقة: مكالمة');
  await expect(box.locator('[data-draft="open"]')).toContainText('لسه ما اتعملتلوش دعوة.');
  await box.getByRole('button', { name: 'اعمل دعوة' }).click();
  const wa = box.getByRole('link', { name: 'ابعتها واتساب' });
  const href = decodeURIComponent((await wa.getAttribute('href'))!);
  expect(invited).toEqual({ p_draft: 'd1' });
  expect(href).toContain('https://wa.me/201035511111?text=');
  expect(href).toContain(`/barber#invite=${'a'.repeat(32)}`);
  await expect(box.locator('[data-draft="open"]')).toContainText('الدعوة اتعملت ولسه ما اتفتحتش.');
  await box.locator('summary').click();
  await expect(box).toContainText('آخر 30 يوم: ١٢ محل جديد، منهم ٥ سجّلهم الفريق');
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    // the card clips what overflows it, so the page width alone would not show a cut button
    const cut = await box.evaluate((el) => { const b = el.getBoundingClientRect();
      return [...el.querySelectorAll('button, a, .note, .pill, summary, span')].filter((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && !x.closest('.table-wrap') && (r.left < b.left - 1 || r.right > b.right + 1); }).map((x) => x.textContent); });
    expect(cut).toEqual([]);
    if (process.env.SHOTS) await box.screenshot({ path: `${process.env.SHOTS}/drafts-${width}.png` });
  }
  await box.getByRole('button', { name: 'الغيه' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'الغيه' }).click();
  await expect.poll(() => cancelled).toEqual({ p_draft: 'd1' });
  await expect(box.locator('[data-draft="cancelled"]')).toContainText('اتلغى');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

for (const width of [320, 1280]) test(`the team finishes a waiting shop: services, hours, staff and photos (${width}px)`, async ({ context, page }) => {
  let sent: { p_draft: string; p_setup: Record<string, unknown> } | undefined;
  const photo = 'http://localhost:3179/brand/logo.png';
  const draft = { id: 'd1', owner_name: 'عم سيد', owner_phone: '+201035511111', shop_name: 'صالون سيد', area: 'شبرا', plan: null, note: '', created_at: '2026-12-15T10:00:00Z', by: 'الأدمن', state: 'open', claimed_shop_id: null, setup: {} };
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'admin', perms: ['shops.read', 'shops.assist'], aal_ok: true } });
    if (name === 'admin_shop_drafts') return route.fulfill({ json: [{ ...draft, setup: sent?.p_setup ?? {} }] });
    if (name === 'admin_shop_draft_setup') { sent = route.request().postDataJSON(); return route.fulfill({ status: 204 }); }
  });
  await context.route('**/api/shop-photo', (route) => route.fulfill({ json: { url: photo } }));
  await page.setViewportSize({ width, height: 900 });
  await openFixture(page, '/admin#shops');
  const box = page.getByRole('region', { name: 'محلات مستنية أصحابها' });
  await expect(box).toContainText('ناقص: الإيميل، الخدمات، المواعيد، العمال، الصور');
  await box.getByRole('button', { name: 'كمّل بيانات المحل' }).click();
  const form = box.getByRole('form', { name: 'بيانات المحل' });
  await form.getByLabel('إيميل صاحب المحل').fill('sayed@example.com');
  await form.getByLabel('قص شعر').fill('٩٠');
  await form.getByRole('button', { name: 'ضيف المواعيد' }).click();
  await form.getByLabel('العمال غير صاحب المحل').fill('حسن\n\n علي ');
  await form.getByLabel('ضيف صورة').setInputFiles('public/brand/logo.png');
  await expect(form.getByRole('img', { name: 'صورة المحل' })).toHaveCount(1);
  const cut = await box.evaluate((el) => { const b = el.getBoundingClientRect();
    return [...el.querySelectorAll('button, input, textarea, .chip, span')].filter((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && (r.left < b.left - 1 || r.right > b.right + 1); }).map((x) => x.outerHTML.slice(0, 120)); });
  expect(cut).toEqual([]);
  if (process.env.SHOTS) await page.waitForTimeout(800).then(() => box.screenshot({ path: `${process.env.SHOTS}/setup-${width}.png` }));
  await form.getByRole('button', { name: 'احفظ البيانات' }).click();
  await expect(box.getByRole('status')).toContainText('اتحفظت بيانات «صالون سيد»');
  expect(sent).toMatchObject({ p_draft: 'd1', p_setup: { email: 'sayed@example.com', services: [{ key: 'hair', price: 90 }], workers: ['حسن', 'علي'], photos: [photo], logo: '' } });
  expect(sent!.p_setup.hours).toHaveLength(7);
  await expect(form).toHaveCount(0);
  await expect(box.getByText('ناقص:')).toHaveCount(0);
});

test('a barber with no shop sees the shop saved in his name and links it', async ({ context, page }) => {
  let claimed: unknown;
  const shops: unknown[] = [];
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'my_shop_drafts') return route.fulfill({ json: claimed ? [] : [{ id: 'd1', shop_name: 'صالون سيد', area: 'شارع شبرا', owner_name: 'عم سيد' }] });
    if (name === 'claim_shop_draft') { claimed = route.request().postDataJSON(); return route.fulfill({ json: 'shop-1' }); }
    const replies: Record<string, unknown> = { my_shops: shops, my_has_gmail: true, my_sign_in_ways: { login: 'phone', phone: '01035511111' } };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await page.setViewportSize({ width: 360, height: 850 });
  await openFixture(page, '/barber');
  const card = page.getByRole('region', { name: 'محل مستنيك' });
  await expect(card).toContainText('صالون سيد');
  await card.getByRole('button', { name: 'ده محلي' }).click();
  await expect.poll(() => claimed).toEqual({ p_draft: 'd1' });
  await expect(card).toHaveCount(0);
});

test('staff who only read shops see the drafts but cannot save, invite or cancel', async ({ context, page }) => {
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['shops.read'], aal_ok: true } });
    if (name === 'admin_shop_drafts') return route.fulfill({ json: [{ id: 'd1', owner_name: 'عم سيد', owner_phone: '+201035511111', shop_name: 'صالون سيد', area: 'شبرا', plan: null, note: '',
      created_at: '2026-12-15T10:00:00Z', by: 'الأدمن', state: 'open', claimed_shop_id: null }] });
  });
  await openFixture(page, '/admin#shops');
  const box = page.getByRole('region', { name: 'محلات مستنية أصحابها' });
  await expect(box.locator('[data-draft="open"]')).toContainText('صالون سيد');
  await expect(box.getByRole('button')).toHaveCount(0);
});

test('the invite link tells the visitor which number to use, and an old link says it ended', async ({ context, page }) => {
  let state = 'open'; const asked: unknown[] = [];
  await useFixture(context, 'customer', (name, route) => {
    if (name !== 'shop_invite_open') return undefined;
    asked.push(route.request().postDataJSON());
    return route.fulfill({ json: state === 'open' ? { state, shop_name: 'صالون سيد', phone_end: '11' } : { state } });
  });
  await context.addInitScript(() => localStorage.removeItem('ehlaqly-auth'));
  await page.setViewportSize({ width: 320, height: 800 });
  await openFixture(page, `/barber#invite=${'b'.repeat(32)}`);
  await expect(page.getByRole('status').filter({ hasText: 'صالون سيد' })).toContainText('آخره 11');
  expect(asked.at(-1)).toEqual({ p_token: 'b'.repeat(32) });
  await expect(page.getByRole('link', { name: 'اعمل حساب حلاق' })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/invite-320.png` });
  state = 'ended';
  await page.reload();
  await expect(page.getByText('الدعوة دي خلصت أو اتستخدمت.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('the holder of the number can say the shop is not his', async ({ context, page }) => {
  let declined: unknown;
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'my_shop_drafts') return route.fulfill({ json: declined ? [] : [{ id: 'd1', shop_name: 'صالون سيد', area: 'شارع شبرا', owner_name: 'عم سيد' }] });
    if (name === 'decline_shop_draft') { declined = route.request().postDataJSON(); return route.fulfill({ json: null }); }
    const replies: Record<string, unknown> = { my_shops: [], my_has_gmail: true, my_sign_in_ways: { login: 'phone', phone: '01035511111' } };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await openFixture(page, '/barber');
  const card = page.getByRole('region', { name: 'محل مستنيك' });
  if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/claim-320.png` });
  await card.getByRole('button', { name: 'مش محلي' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'أيوه، مش محلي' }).click();
  await expect.poll(() => declined).toEqual({ p_draft: 'd1' });
  await expect(card).toHaveCount(0);
});
