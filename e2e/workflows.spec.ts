import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

test('Need help offers human support and never loads the retired support bot', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  const botRequests: string[] = [];
  await useFixture(context, 'customer', (name, route) => {
    if (['help_bot_enabled', 'faq_list', 'faq_hit', 'faq_miss'].includes(name)) botRequests.push(name);
    if (name === 'support_contacts') return route.fulfill({ json: { whatsapp: '201000000000', email: 'support@example.invalid' } });
    if (name === 'support_ticket_list') return route.fulfill({ json: { items: [], hasMore: false } });
  });
  await openFixture(page, '/account');
  const help = page.getByRole('button', { name: 'محتاج مساعدة؟', exact: true });
  await expect(help).toHaveCount(1);
  const region = page.getByRole('region', { name: 'محتاج مساعدة؟' });
  await expect(region).toHaveCount(0);
  await help.focus();
  await page.keyboard.press('Enter');
  await expect(region).toBeVisible();
  await expect(region.locator('a[href="https://wa.me/201000000000"]')).toBeVisible();
  await expect(region.locator('a[href="mailto:support@example.invalid"]')).toBeVisible();
  await expect(region.locator('.faq-bot')).toHaveCount(0);
  await expect(region.getByRole('button', { name: 'أسئلة شائعة', exact: true })).toHaveCount(0);
  await region.getByRole('button', { name: 'طلبات الدعم', exact: true }).click();
  await expect(region.getByRole('button', { name: 'طلب دعم جديد' })).toBeVisible();
  await help.click();
  await expect(region).toHaveCount(0);
  expect(botRequests).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('a booking-only platform role can filter bookings without opening payments', async ({ context, page }) => {
  const ref = '00000000-0000-0000-0000-000000000022';
  const seen: object[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({
      json: { role: `custom:${ID}`, role_label: 'مراجعة الحجوزات', perms: ['bookings.read'], aal_ok: true },
    });
    if (name === 'admin_bookings') {
      seen.push(route.request().postDataJSON());
      return route.fulfill({ json: { hasMore: false, items: [
        { id: ID, group_id: ref, no: 25, shop: 'صالون الاختبار', status: 'booked', source: 'app', created_at: '2026-12-04T10:00:00Z' },
        { id: ref, group_id: ref, no: 26, booking_no: 7, shop: 'فرع الاختبار', status: 'booked', source: 'app', created_at: '2026-12-04T10:00:00Z' },
      ] } });
    }
  });
  await openFixture(page, '/admin#bookings');
  await expect(page.getByRole('button', { name: 'الحجوزات' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.admin-tabs').getByRole('button', { name: 'المدفوعات' })).toHaveCount(0);
  await page.getByLabel('مرجع الحجز').fill(ref);
  await page.getByLabel('حالة الحجز').selectOption('booked');
  await page.getByRole('button', { name: 'دوّر', exact: true }).click();
  await expect(page.getByText(/^صالون الاختبار · #(25|٢٥)$/)).toBeVisible();
  await expect(page.getByText(/فرع الاختبار · رقم الحجز [7٧]/)).toBeVisible();
  expect(seen.at(-1)).toMatchObject({ p_reference: ref, p_status: 'booked' });
});

test('a service draft keeps its selection, actual price and duration after a theme and language change', async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await useFixture(context, 'customer', (name, route) => {
    if (name === 'shop_customer_slots') {
      const { p_day } = route.request().postDataJSON();
      return route.fulfill({ json: { slots: [
        { at: `${p_day}T14:00:00Z`, state: 'available' },
        { at: `${p_day}T14:30:00Z`, state: 'full' },
        { at: `${p_day}T15:00:00Z`, state: 'unavailable' },
      ], next: null } });
    }
    const replies: Record<string, unknown> = {
      shop_public: { id: ID, slug: 'fixture', name: 'صالون الاختبار', area: 'المعادي', lat: 30, lng: 31, photos: [],
        hours: '', offer: null, rating_avg: 0, rating_count: 0, is_open: true, bookable: true, chairs: [], queue_len: 0, free_chairs: 1,
        google_place_id: null, mode: 'system', services: [
          { key: 'hair', name: 'قص شعر', price: 90, duration_min: 25 },
          { key: 'beard', name: 'دقن', price: 45, duration_min: 15 },
        ] },
      shop_loyalty: null, shop_book_window: { ahead_days: 7 },
      shop_queue_state: { now_open: true, reason: null, wait_min: 0, limit: null },
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/s/fixture');
  await page.evaluate(() => {
    localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'light', lang: 'ar' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'ehlaqly:prefs' }));
  });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const hair = page.locator('.customer-services .svc').first();
  await expect(hair).toHaveAttribute('aria-pressed', 'false');
  await hair.click();
  await page.getByRole('button', { name: 'تخطي اختيار الخدمة', exact: true }).click();
  await expect(hair).toHaveAttribute('aria-pressed', 'false');
  // 3 steps (decision 65): services → time → confirm
  await page.getByRole('button', { name: 'التالي: الميعاد', exact: true }).click();
  await page.getByRole('button', { name: 'التالي: التأكيد', exact: true }).click();
  await expect(page.locator('.summary')).toContainText('السعر يتحدد في المحل');
  await expect(page.getByRole('button', { name: 'تأكيد الحجز', exact: true })).toBeEnabled();
  await page.locator('.book-step').first().click();
  await hair.click();
  const beard = page.locator('.customer-services .svc').nth(1);
  await expect(beard).toHaveText(/(45|٤٥).*(15|١٥)/);
  await beard.click();
  await expect(beard).toHaveAttribute('aria-pressed', 'true');
  // decision 84: the optional haircut details start folded
  const note = page.locator('.style-pick input');
  await expect(page.locator('details.style-pick')).not.toHaveAttribute('open', '');
  await page.locator('.style-pick > summary').click();
  await note.fill('خلّي الطول زي ما هو');
  await page.getByRole('button', { name: 'التالي: الميعاد', exact: true }).click();
  await page.getByRole('button', { name: /اختار يوم وساعة/ }).click();
  await page.locator('.day-pick .day-btn').nth(1).click();
  const slot = page.locator('.slot').first();
  await expect(page.locator('.slot.full')).toBeDisabled();
  await expect(page.locator('.slot.unavailable')).toBeDisabled();
  await expect(page.locator('.slot.full')).toContainText('محجوز بالكامل');
  await expect(slot).toContainText('متاح');
  await slot.click();
  await expect(slot).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.day-pick .day-btn').nth(1)).toHaveClass(/\bon\b/);
  await page.getByRole('button', { name: 'التالي: التأكيد', exact: true }).click();
  await expect(page.locator('.summary')).toContainText(/135|١٣٥/);
  await expect(page.locator('.summary')).toContainText(/40|٤٠/);
  await page.locator('.book-step').nth(1).click();
  await page.evaluate(() => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'dark', lang: 'en' })));
  await openFixture(page, '/s/fixture');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  // the reload comes back on the time step with every choice kept
  await expect(page.locator('.day-pick .day-btn').nth(1)).toHaveClass(/\bon\b/);
  await expect(slot).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.book-step').first().click();
  await expect(beard).toHaveAttribute('aria-pressed', 'true');
  await expect(note).toHaveValue('خلّي الطول زي ما هو');
  await page.locator('.book-step').nth(2).click();
  await expect(page.locator('.summary')).toContainText('135');
  await expect(page.locator('.summary')).toContainText(/40 min/i);
});

for (const plan of ['basic', 'pro'] as const) {
  test(`the ${plan} desk respects booking access and retries with the same key`, async ({ context, page }) => {
    const attempts: object[] = [];
    let arrival: { p_ticket: string; p_services: string[] } | undefined;
    await useFixture(context, 'barber', (name, route) => {
      if (name === 'shop_choose_arrival_services') {
        arrival = route.request().postDataJSON();
        return route.fulfill({ json: null });
      }
      if (name === 'shop_desk_book_retryable') {
        attempts.push(route.request().postDataJSON());
        return attempts.length === 1 ? route.abort('failed') : route.fulfill({ json: { id: ID, no: 33, status: 'queued' } });
      }
      const replies: Record<string, unknown> = {
        my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
          plan, tier: plan === 'pro' ? 2 : 3, mode: plan === 'pro' ? 'system' : 'simple', plan_name: plan, used: 1, limit: 100 }],
        shop_entitlements: { features: plan === 'pro' ? ['pos', 'queue', 'requests'] : ['requests'] },
        shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
        shop_requests: [], shop_accepted: plan === 'basic' ? [{
          id: ID, group_id: ID, no: 25, name: 'عميل وصل للمحل', status: 'queued',
          services: arrival?.p_services ?? [], price: arrival ? 120 : 0,
        }] : [], shop_state: { chairs: [], queue: [] },
        shop_desk_info: { name: 'صالون الاختبار', services: [{ key: 'hair', name: 'قص شعر', duration_min: 25, price: 120, offered: true }], barbers: [] },
        shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
        shop_dashboard: { day: '2026-12-04', sales: { invoices: 0, total: 0, by_kind: { service: 0, product: 0, drink: 0, custom: 0 } },
          bookings: 0, served: 0, waiting: 0, requests: 0, free_slots: 0, next_free: null, upcoming: [], low_stock: [] },
        shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
      };
      return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
    });
    await openFixture(page, '/barber');
    const open = page.getByRole('button', { name: 'إضافة زبون', exact: true });
    await expect(page.getByText('صالون الاختبار', { exact: true }).first()).toBeVisible();
    if (plan === 'basic') {
      await expect(open).toHaveCount(0);
      expect(attempts).toHaveLength(0);
      const card = page.locator('.acc-card').filter({ hasText: 'عميل وصل للمحل' });
      await expect(card.getByText('السعر يتحدد في المحل', { exact: true })).toBeVisible();
      await card.getByText('حدد الخدمات عند الوصول', { exact: true }).click();
      await card.getByRole('checkbox', { name: /قص شعر/ }).check();
      await card.getByRole('button', { name: 'حفظ الخدمات', exact: true }).click();
      await expect(card.getByText(/^(120|١٢٠) جنيه$/)).toBeVisible();
      expect(arrival).toEqual({ p_ticket: ID, p_services: ['hair'] });
      return;
    }
    await page.getByRole('button', { name: 'سيستم المحل', exact: true }).filter({ visible: true }).first().click();
    await open.click();
    const form = page.getByRole('region', { name: 'حجز جديد' });
    await form.getByLabel('اسم الزبون').fill('عميل تجريبي');
    await form.getByRole('button', { name: /قص شعر/ }).click();
    await form.getByRole('button', { name: /^احجز/ }).click();
    await expect(form.getByRole('alert')).toBeVisible();
    await openFixture(page, '/barber');
    await open.click();
    await expect(form.getByLabel('اسم الزبون')).toHaveValue('عميل تجريبي');
    await form.getByRole('button', { name: /^احجز/ }).click();
    await expect(form).toHaveCount(0);
    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toEqual(attempts[1]);
  });
}

test('invoice sources show two new labels and keep older receipt labels', async ({ context, page }) => {
  const receipts = [
    { id: '00000000-0000-0000-0000-000000000031', no: 31, customer_name: 'حجز تجريبي', source: 'street', source_kind: 'booking' },
    { id: '00000000-0000-0000-0000-000000000032', no: 32, customer_name: 'زيارة تجريبية', source: 'app', source_kind: 'direct' },
    { id: '00000000-0000-0000-0000-000000000033', no: 33, customer_name: 'فاتورة سابقة', source: 'phone', source_kind: null },
  ].map((r) => ({
    ...r, created_at: '2026-12-04T11:00:00Z', shop_name: 'صالون الاختبار',
    items: [{ name: 'قص شعر', price: 80 }], total: 80, discount: 0, pay_method: 'cash',
  }));
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'shop_invoice') {
      const { p_receipt } = route.request().postDataJSON();
      return route.fulfill({ json: receipts.find((r) => r.id === p_receipt) });
    }
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true,
        owner: true, state: 'active', plan: 'pro', tier: 2, mode: 'system', plan_name: 'Pro', used: 1, limit: 100 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests'] },
      shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
      shop_invoices: receipts, shop_debts: { total: 0, limit: 0, customers: [] }, shop_state: { chairs: [], queue: [] },
      desk_favorites_get: [], shop_requests: [], shop_accepted: [],
      shop_desk_info: { name: 'صالون الاختبار', services: [], barbers: [], photos: [] },
      shop_unbilled_history: { rows: [], hasMore: false },
      shop_dashboard: { day: '2026-12-04', sales: { invoices: 0, total: 0, by_kind: { service: 0, product: 0, drink: 0, custom: 0 } },
        bookings: 0, served: 0, waiting: 0, requests: 0, free_slots: 0, next_free: null, upcoming: [], low_stock: [] },
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await page.setViewportSize({ width: 390, height: 850 });
  await openFixture(page, '/barber');
  await page.getByRole('button', { name: 'المزيد', exact: true }).click();
  await page.getByRole('button', { name: 'الفواتير', exact: true }).click();
  for (const [no, label] of [[31, 'حجز احلقلي'], [32, 'زيارة مباشرة'], [33, 'اتصل بالتليفون']] as const) {
    await page.locator('.receipt-row').filter({ hasText: `#${no}` }).click();
    await expect(page.locator('#print-receipt').getByText(label, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'رجوع للفواتير', exact: true }).click();
  }
});

test('my bookings shows the queue, the wait and the actions on an upcoming booking', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  const mine = '00000000-0000-0000-0000-000000000018';
  const chair = '00000000-0000-0000-0000-000000000019';
  let cancelled: { p_ticket: string } | undefined;
  const booking = (over: object) => ({
    request_id: ID, booking_no: 42, shop: 'صالون الاختبار', slug: 'fixture', area: 'المعادي', people: 1, status: 'queued', tab: 'upcoming',
    numbers: [7], services: [['hair']], styles: [null], barber: null, price: 120, scheduled_at: null,
    requested_at: '2026-12-08T10:00:00Z', finished_at: null, reject_reason: null, ...over,
  });
  await useFixture(context, 'customer', (name, route) => {
    if (name === 'cancel') { cancelled = route.request().postDataJSON(); return route.fulfill({ json: null }); }
    const replies: Record<string, unknown> = {
      my_bookings: [booking({}), booking({ request_id: chair, status: 'cancelled', tab: 'cancelled', booking_no: 41 })],
      tickets: [{ id: mine, status: 'queued', shop_id: ID }],
      booking_ticket_info: { name: 'صالون الاختبار', slug: 'fixture', area: 'المعادي', lat: 30.05, lng: 31.25, phone: null, chat_open: false },
      shop_mode: 'system',
      shop_state: { chairs: [], queue: [
        { id: ID, no: 6, start_min: 0, chair_id: chair, mine: false },
        { id: mine, no: 7, start_min: 15, chair_id: chair, mine: true },
      ] },
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/bookings');
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveText([/القادمة/, /السابقة/, /الملغاة/]);
  const card = page.locator('.bk-up');
  await expect(card).toHaveCount(1);
  await expect(card.locator('.pill')).toHaveText('مؤكد');
  await expect(card.locator('.bk-no strong')).toHaveText(/^(42|٤٢)$/);
  await expect(card.locator('.bk-stats')).toContainText('قبلك في الدور');
  await expect(card.locator('.bk-stats')).toContainText(/1|١/);
  await expect(card.locator('.bk-stats')).toContainText(/(15|١٥) دقيقة/);
  await expect(card.getByRole('link', { name: 'اللوكيشن' })).toHaveAttribute('href', /destination=30\.050000,31\.250000/);
  await expect(card.getByRole('link', { name: 'تفاصيل الحجز' })).toHaveAttribute('href', `/r/${ID}`);
  await expect(card.getByRole('button', { name: 'هتأخر شوية' })).toBeVisible();
  await card.getByRole('button', { name: 'إلغاء الحجز' }).click();
  await card.getByRole('button', { name: 'أيوه الغي' }).click();
  await expect.poll(() => cancelled?.p_ticket).toBe(mine);
  await tabs.nth(2).click();
  await expect(page.locator('.booking-card')).toContainText(/41|٤١/);
  await expect(page.getByRole('link', { name: 'احجز تاني' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('the account greets by name, edits it, sends a suggestion and signs out in red', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  let renamed: { p_name: string; p_phone: string } | undefined;
  let idea: { p_subject: string; p_body: string } | undefined;
  await useFixture(context, 'customer', (name, route) => {
    if (name === 'ensure_profile') { renamed = route.request().postDataJSON(); return route.fulfill({ json: {} }); }
    if (name === 'support_ticket_create') { idea = route.request().postDataJSON(); return route.fulfill({ json: ID }); }
    return undefined;
  });
  await openFixture(page, '/account');
  await expect(page.locator('.acc-hi')).toHaveText('أهلاً يا حساب');
  for (const label of ['بياناتي الشخصية', 'الحلاقين المفضلين', 'الأجهزة المسجلة', 'الإشعارات', 'اللغة', 'المظهر', 'ساعدنا نطور احلقلي']) {
    await expect(page.locator('.account-menu .account-row', { hasText: label })).toHaveCount(1);
  }
  await page.getByRole('button', { name: 'تعديل الاسم' }).click();
  await page.locator('#acc-name').fill('مصطفى علي');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  await expect(page.locator('.acc-hi')).toHaveText('أهلاً يا مصطفى');
  expect(renamed).toEqual({ p_name: 'مصطفى علي', p_phone: '' });
  await page.locator('.account-row', { hasText: 'ساعدنا نطور احلقلي' }).click();
  await page.getByLabel('قولنا إيه اللي يخلّي احلقلي أحسن ليك.').fill('عايز أشوف صور أكتر للمحلات');
  await page.getByRole('button', { name: 'ابعت الاقتراح' }).click();
  await expect(page.getByText('شكرًا! اقتراحك وصل للفريق.')).toBeVisible();
  expect(idea?.p_subject).toBe('اقتراح لتطوير احلقلي');
  expect(idea?.p_body).toBe('عايز أشوف صور أكتر للمحلات');
  await expect(page.getByRole('button', { name: 'تسجيل الخروج' })).toHaveClass(/\bdanger\b/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('the pro desk home greets the owner and opens «حجز جديد» on a set time', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  const added: Record<string, unknown>[] = [];
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'shop_desk_book_retryable') { added.push(route.request().postDataJSON()); return route.fulfill({ json: { id: ID, no: 7, status: 'queued' } }); }
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 100 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests'] },
      shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
      shop_state: { chairs: [], queue: [] },
      shop_desk_info: { name: 'صالون الاختبار', services: [{ key: 'hair', name: 'قص شعر', duration_min: 25, price: 120, offered: true }], barbers: [] },
      shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-04', sales: { invoices: 0, total: 0, by_kind: { service: 0, product: 0, drink: 0, custom: 0 } },
        bookings: 0, served: 0, waiting: 0, requests: 0, free_slots: 0, next_free: null, upcoming: [], low_stock: [] },
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  await expect(page.locator('.desk-hello')).toHaveText(/^(صباح|مساء) الخير يا حساب$/);
  await page.getByRole('button', { name: 'سيستم المحل', exact: true }).filter({ visible: true }).first().click();
  const acts = page.locator('.quick-acts .quick-act');
  await expect(acts).toHaveText(['إضافة زبون', 'حجز جديد', 'فاتورة جديدة', 'سوّق لمحلك']);
  // decision 52: an empty list offers its first action
  const empty = page.getByRole('region', { name: 'المواعيد والدور', exact: true }).locator('.empty-ico');
  await expect(empty.getByRole('button', { name: 'حجز جديد' })).toBeVisible();
  await acts.filter({ hasText: 'حجز جديد' }).click();
  const form = page.getByRole('region', { name: 'حجز جديد' });
  await expect(form.getByRole('tab', { name: 'ميعاد' })).toHaveAttribute('aria-selected', 'true');
  // decision 47: a short task is a bottom sheet
  const sheet = page.getByRole('dialog', { name: 'حجز جديد' });
  await expect(sheet).toBeVisible();
  // the sheet belongs to the screen, over the bottom bar, not to the scrolled page
  await expect.poll(() => sheet.evaluate((el) => {
    const back = el.parentElement!, box = back.getBoundingClientRect();
    return box.top === 0 && Math.round(box.height) === innerHeight && back.contains(document.elementFromPoint(innerWidth / 2, innerHeight - 30));
  })).toBe(true);
  await sheet.getByRole('button', { name: 'اقفل', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'حجز جديد' })).toHaveCount(0);
  await page.getByRole('button', { name: 'إضافة زبون', exact: true }).click();
  await expect(form.getByRole('tab', { name: 'ميعاد' })).toHaveAttribute('aria-selected', 'false');
  // decision 7: no name, no service → one tap adds «زبون» on the usual haircut
  await form.getByRole('button', { name: /^ضيفه للدور/ }).click();
  await expect.poll(() => added.length).toBe(1);
  expect(added[0]).toMatchObject({ p_name: 'زبون', p_services: ['hair'], p_at: null });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
