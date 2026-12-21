import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

test('smart home uses real upcoming and chair state, with responsive layout', async ({ context, page }) => {
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'dash'); }, { id: ID });
  await page.setViewportSize({ width: 375, height: 812 });
  const next = new Date(Date.now() + 20 * 60_000).toISOString();
  const later = new Date(Date.now() + 60 * 60_000).toISOString();
  const future = new Date(Date.now() + 2 * 86400_000).toISOString();
  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 100 }],
      shop_entitlements: { features: ['queue', 'requests', 'pos', 'stock'] },
      shop_my_access: { role: 'owner', perms: ['queue', 'pos'] },
      shop_state: { chairs: [
        { id: 'free', position: 0, barber: 'أحمد', status: 'free' },
        { id: 'break', position: 1, barber: 'محمد', status: 'off', off_reason: 'break' },
        { id: 'off', position: 2, barber: 'علي', status: 'off', off_reason: 'out_of_service' },
      ], queue: [] },
      shop_desk_info: { name: 'صالون الاختبار', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [{ id: 'future', group_id: 'g-future', name: 'زبون بعد بكرة', no: null, services: [], price: 0, status: 'booked', scheduled_at: future, can_chat: false }], shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-12', sales: { invoices: 0, total: 0 }, bookings: 2, served: 1, waiting: 0, requests: 1, free_slots: 3, next_free: null,
        upcoming: [{ id: 'later', name: 'زبون تالي', at: later, scheduled: true, status: 'booked', no: 0, services: [] },
          { id: 'next', name: 'زبون قادم', at: next, scheduled: true, status: 'booked', no: 0, services: [] }],
        low_stock: [{ id: 'item', name: 'شامبو', stock: 1, kind: 'product' }] },
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const home = page.locator('[data-smart-home]');
  await expect(home.getByRole('region', { name: 'ملخص النهارده' })).toBeVisible();
  const nextCard = home.getByRole('region', { name: 'الزبون القادم' });
  await expect(nextCard.getByText('زبون قادم', { exact: true })).toBeVisible();
  await expect(home.getByRole('region', { name: 'باقي المواعيد' }).getByText('زبون تالي', { exact: true })).toBeVisible();
  await expect(home.getByText('زبون قادم', { exact: true })).toHaveCount(1);
  await expect(home.getByRole('region', { name: 'باقي المواعيد' }).getByText('زبون بعد بكرة', { exact: true })).toBeVisible();
  const chairs = home.getByRole('region', { name: 'الكراسي', exact: true });
  await expect(chairs.getByText('استراحة', { exact: true })).toBeVisible();
  await expect(chairs.getByText('خارج الخدمة', { exact: true })).toBeVisible();
  await expect(home.getByRole('region', { name: 'محتاج اهتمامك' }).getByText(/شامبو/)).toBeVisible();
  const summary = home.getByRole('region', { name: 'ملخص النهارده' });
  await expect(summary.getByRole('button', { name: /طلب مستني ردك/ })).toBeVisible();
  await summary.getByRole('button', { name: 'باقي الأرقام' }).click();
  await expect(summary.getByText('زبون خلص')).toBeVisible();
  await summary.getByRole('button', { name: 'أرقام أقل' }).click();
  await expect(summary.getByText('زبون خلص')).toHaveCount(0);
  const sections = home.getByRole('region', { name: 'كل الأقسام', exact: true });
  const find = sections.getByRole('searchbox');
  await find.fill('الطلبات');
  await expect(sections.getByRole('button', { name: 'الطلبات', exact: true })).toBeVisible();
  await expect(sections.getByRole('button', { name: 'بيع', exact: true })).toHaveCount(0);
  await find.clear();
  await expect(sections.getByRole('button', { name: 'بيع', exact: true })).toBeVisible();
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await home.evaluate(el => el.getBoundingClientRect().right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await nextCard.getByRole('button', { name: 'الحجوزات المؤكدة' }).click();
  await expect(page.getByRole('heading', { name: /طلبات جديدة/ })).toBeVisible();
});

test('smart home respects theme, language direction, reduced motion and mobile/desktop widths', async ({ context, page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await context.addInitScript(({ id, initialPrefs }) => {
    if (!localStorage.getItem('ehlaqly:prefs')) localStorage.setItem('ehlaqly:prefs', JSON.stringify(initialPrefs));
    localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'dash');
  }, { id: ID, initialPrefs: { theme: 'light', style: 'pro', look: 2, lang: 'ar', text: 'md', motion: 'auto' } });

  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'prefs-home', name: 'صالون الإعدادات', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 100 }],
      shop_entitlements: { features: ['queue', 'requests', 'pos'] },
      shop_my_access: { role: 'owner', perms: ['queue', 'pos'] },
      shop_state: { chairs: [], queue: [] },
      shop_desk_info: { name: 'صالون الإعدادات', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [], shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-13', sales: { invoices: 0, total: 0 }, bookings: 0, served: 0, waiting: 0, requests: 0, free_slots: 0, next_free: null,
        upcoming: [], low_stock: [] },
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });

  await openFixture(page, '/barber');
  const home = page.locator('[data-smart-home]');
  await expect(home).toBeVisible();

  const combinations = [
    { theme: 'light', lang: 'ar', motion: 'auto', dir: 'rtl' },
    { theme: 'dark', lang: 'ar', motion: 'reduce', dir: 'rtl' },
    { theme: 'light', lang: 'en', motion: 'auto', dir: 'ltr' },
    { theme: 'dark', lang: 'en', motion: 'reduce', dir: 'ltr' },
  ] as const;

  for (const prefs of combinations) {
    await page.evaluate((next) => {
      const current = JSON.parse(localStorage.getItem('ehlaqly:prefs') || '{}');
      localStorage.setItem('ehlaqly:prefs', JSON.stringify({ ...current, theme: next.theme, lang: next.lang, motion: next.motion }));
    }, prefs);
    await page.reload();
    await expect(home).toBeVisible();
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', prefs.theme);
    await expect(html).toHaveAttribute('data-motion', prefs.motion);
    await expect(html).toHaveAttribute('lang', prefs.lang);
    await expect(html).toHaveAttribute('dir', prefs.dir);

    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      expect(await home.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
  }
});

test('basic plan opens on requests and renders permitted Smart Home summary', async ({ context, page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'basic-shop', name: 'صالون أساسي', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'start', tier: 3, mode: 'simple', plan_name: 'start', used: 2, limit: 30 }],
      shop_entitlements: { features: ['requests', 'stats'] },
      shop_my_access: { role: 'owner', perms: ['requests'] },
      shop_state: { chairs: [], queue: [] },
      shop_desk_info: { name: 'صالون أساسي', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [], desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-12', sales: { invoices: 0, total: 0 }, bookings: 1, served: 2, waiting: 0, requests: 1, free_slots: 4, next_free: null,
        upcoming: [], low_stock: [] },
      shop_report: { customers: 2, income: 300, app_bookings: 1, no_shows: 0 },
      shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  await expect(page.getByRole('heading', { name: /طلبات جديدة/ })).toBeVisible();
  await page.getByRole('button', { name: 'المزيد' }).click();
  await page.getByRole('button', { name: 'الرئيسية' }).click();
  const home = page.locator('[data-smart-home]');
  await expect(home.getByRole('region', { name: 'ملخص النهارده' })).toBeVisible();
  await expect(home.getByRole('heading', { name: 'النهارده', exact: true })).toBeVisible();
  await expect(home.getByRole('button', { name: 'فاتورة جديدة' })).toHaveCount(0);
});

test('system only hides customer-marketplace features', async ({ context, page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'system-shop', name: 'صالون سيستم', is_verified: true, is_open: false, owner: true, state: 'active',
        plan: 'system', tier: 2, mode: 'system', plan_name: 'system', used: 0, limit: 0 }],
      shop_entitlements: { features: ['pos', 'queue', 'accounts', 'reports', 'money', 'staff', 'stock', 'customers'] },
      shop_my_access: { role: 'owner', perms: ['pos', 'queue', 'accounts'] },
      shop_state: { chairs: [], queue: [] },
      shop_desk_info: { name: 'صالون سيستم', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [], shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-12', sales: { invoices: 1, total: 100, average: 100 }, bookings: 0, served: 1, waiting: 0, requests: 0, free_slots: 0, next_free: null,
        upcoming: [], low_stock: [] },
      shop_team: { members: [], branches: [] }, shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  await page.getByRole('button', { name: 'المزيد' }).click();
  await page.getByRole('button', { name: 'بيانات المحل' }).click();
  await expect(page.getByRole('tab', { name: 'عروض' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'التقييمات' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'QR والشاشة' })).toHaveCount(0);
  await expect(page.getByText('شوف صفحة محلك زي الزبون')).toHaveCount(0);
  await expect(page.getByText('اكسب شهور ببلاش')).toHaveCount(0);
  await page.getByRole('button', { name: 'المزيد' }).click();
  await expect(page.getByText('مشاركة المحل')).toHaveCount(0);
});

test('smart home follows the selected shop plan and staff permissions when switching branches', async ({ context, page }) => {
  const mainId = ID;
  const branchId = '00000000-0000-0000-0000-000000000018';
  const barberId = '00000000-0000-0000-0000-000000000019';
  const dashboardShopIds: string[] = [];
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'my_shops') return route.fulfill({ json: [
      { id: mainId, slug: 'business-main', name: 'الرئيسي بيزنس', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'chain', tier: 1, mode: 'system', plan_name: 'chain', used: 2, limit: 0 },
      { id: branchId, slug: 'business-branch', name: 'فرع بيزنس', is_verified: true, is_open: true, owner: true, state: 'active', main_shop_id: mainId,
        plan: 'chain', tier: 1, mode: 'system', plan_name: 'chain', used: 1, limit: 0 },
      { id: barberId, slug: 'staff-basic', name: 'محل أساسي للعامل', is_verified: true, is_open: true, owner: false, state: 'active',
        plan: 'start', tier: 3, mode: 'simple', plan_name: 'start', used: 3, limit: 30 },
    ] });
    if (name === 'shop_entitlements') return route.fulfill({ json: { features: ['requests', 'queue', 'pos', 'reports', 'money', 'staff', 'branches'] } });
    if (name === 'shop_my_access') {
      const shopId = route.request().postDataJSON()?.p_shop;
      return route.fulfill({ json: shopId === barberId
        ? { role: 'barber', perms: ['requests'] }
        : { role: 'owner', perms: ['requests', 'queue', 'pos', 'report', 'accounts', 'custom'] } });
    }
    if (name === 'shop_dashboard') {
      const shopId = route.request().postDataJSON()?.p_shop;
      dashboardShopIds.push(String(shopId));
      return route.fulfill({ json: { day: '2026-12-13', sales: { invoices: 0, total: 0 }, bookings: 0, served: 0, waiting: 0, requests: 0,
        free_slots: 0, next_free: null, upcoming: [], low_stock: [] } });
    }
    if (['shop_home_numbers', 'shop_home_status', 'shop_setup_get', 'shop_approval_info'].includes(name)) return route.fulfill({ json: null });
    if (name === 'shop_report') return route.fulfill({ json: { customers: 0, income: 0, app_bookings: 0, no_shows: 0 } });
    if (['shop_state', 'shop_desk_info', 'shop_requests', 'shop_accepted', 'shop_unbilled_history', 'desk_favorites_get'].includes(name)) {
      return route.fulfill({ json: name === 'shop_state' ? { chairs: [], queue: [] } : name === 'shop_unbilled_history' ? { rows: [], hasMore: false } : [] });
    }
    return undefined;
  });

  await openFixture(page, '/barber');
  await expect(page.locator('[data-smart-home]')).toBeVisible();
  const shopPicker = page.locator('.shop-switch select');
  await expect(shopPicker).toBeVisible();
  await expect(shopPicker.locator('option')).toHaveCount(3);
  await shopPicker.selectOption(branchId);
  await expect.poll(() => dashboardShopIds.includes(branchId)).toBe(true);
  await expect(page.locator('[data-smart-home]')).toBeVisible();

  await shopPicker.selectOption(barberId);
  await expect.poll(() => dashboardShopIds.includes(barberId)).toBe(true);
  await page.getByRole('button', { name: 'الرئيسية' }).click();
  await expect(page.locator('[data-smart-home]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'فاتورة جديدة' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'الدور والكراسي' })).toHaveCount(0);
});


test('home shortcuts and modules are personalizable without changing plan access', async ({ context, page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  let moduleHide: string[] = [];
  let moduleOrder: string[] = [];
  let favoriteKeys = ['requests'];
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'shop_home_modules_set') {
      const body = route.request().postDataJSON() as { p_hide: string[]; p_order: string[] };
      moduleHide = body.p_hide;
      moduleOrder = body.p_order;
      return route.fulfill({ json: { hide: moduleHide, order: moduleOrder } });
    }
    if (name === 'desk_favorites_set') {
      const body = route.request().postDataJSON() as { p_keys: string[] };
      favoriteKeys = body.p_keys;
      return route.fulfill({ json: favoriteKeys });
    }
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'basic-home', name: 'صالون أساسي', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'start', tier: 3, mode: 'simple', plan_name: 'start', used: 2, limit: 30 }],
      shop_entitlements: { features: ['requests', 'stats'] },
      shop_my_access: { role: 'owner', perms: ['requests'] },
      shop_state: { chairs: [], queue: [] },
      shop_desk_info: { name: 'صالون أساسي', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [], desk_favorites_get: favoriteKeys,
      shop_dashboard: { day: '2026-12-12', sales: { invoices: 0, total: 0 }, bookings: 1, served: 0, waiting: 0, requests: 1, free_slots: 0, next_free: null,
        upcoming: [{ id: 'next', name: 'زبون قادم', at: new Date(Date.now() + 20 * 60_000).toISOString(), scheduled: true, status: 'booked', no: 0, services: [] }],
        low_stock: [] },
      shop_report: { customers: 2, income: 300, app_bookings: 1, no_shows: 0 },
      shop_home_status: { visible: true, hidden_reasons: [], sub: null, hide: [], order: [], module_hide: moduleHide, module_order: moduleOrder },
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  await page.getByRole('button', { name: 'المزيد' }).click();
  await page.getByRole('button', { name: 'الرئيسية' }).click();
  const home = page.locator('[data-smart-home]');
  const favourites = home.getByRole('region', { name: 'اختصاراتك' }).first();
  await expect(favourites.getByRole('button', { name: 'الطلبات' })).toBeVisible();

  await home.getByRole('button', { name: 'تخصيص الرئيسية' }).click();
  const dialog = page.getByRole('dialog', { name: 'تخصيص الرئيسية' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('region', { name: 'أقسام الرئيسية' }).getByRole('button', { name: 'طلّع الزبون القادم لفوق' }).click();
  await expect.poll(() => moduleOrder.indexOf('next')).toBeLessThan(moduleOrder.indexOf('summary'));
  await dialog.getByRole('region', { name: 'اختصاراتك' }).getByRole('button', { name: 'الأرقام' }).click();
  await expect(favourites.getByRole('button', { name: 'الأرقام' })).toBeVisible();

  await dialog.getByRole('region', { name: 'أقسام الرئيسية' }).getByRole('button', { name: 'محتاج اهتمامك · ظاهر', exact: true }).click();
  await expect(home.getByRole('region', { name: 'محتاج اهتمامك' })).toHaveCount(0);

  // The display choice changes presentation only: this simple plan still cannot open POS or the queue.
  await dialog.getByRole('button', { name: 'كاملة' }).click();
  await expect(dialog.getByRole('button', { name: 'كاملة' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'إغلاق' }).click();
  await expect(home.getByRole('button', { name: 'فاتورة جديدة' })).toHaveCount(0);
  await expect(home.getByRole('button', { name: 'الدور والكراسي' })).toHaveCount(0);
  expect(moduleHide).toContain('attention');
  expect(moduleOrder).toContain('sections');
  expect(favoriteKeys).toContain('stats');

  // Leaving and returning to Home must keep the saved layout in the current shop state.
  await page.getByRole('button', { name: 'المزيد' }).click();
  await page.getByRole('button', { name: 'الرئيسية' }).click();
  const homeAgain = page.locator('[data-smart-home]');
  await expect(homeAgain.getByRole('region', { name: 'محتاج اهتمامك' })).toHaveCount(0);
  await expect(homeAgain.getByRole('region', { name: 'اختصاراتك' }).first().getByRole('button', { name: 'الأرقام', exact: true })).toBeVisible();
  expect(await homeAgain.locator('#smart-home-next').evaluate((el) => {
    const summary = document.getElementById('smart-home-summary');
    return !!summary && !!(el.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING);
  })).toBe(true);
});

test('smart home timeline shows real status, staff, Cairo date and authorized actions only', async ({ context, page }) => {
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'dash'); }, { id: ID });
  await page.setViewportSize({ width: 375, height: 812 });
  const nextAt = new Date(Date.now() + 25 * 60_000).toISOString();
  const calledAt = new Date(Date.now() + 5 * 60_000).toISOString();
  const queuedAt = new Date(Date.now() + 10 * 60_000).toISOString();
  const called: string[] = [];
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'shop_arrived') {
      const body = route.request().postDataJSON() as { p_chair: string };
      called.push(`arrived:${body.p_chair}`);
      return route.fulfill({ json: {} });
    }
    if (name === 'shop_start_next') {
      const body = route.request().postDataJSON() as { p_chair: string };
      called.push(`start:${body.p_chair}`);
      return route.fulfill({ json: {} });
    }
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'timeline-shop', name: 'صالون التايملاين', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 3, limit: 100 }],
      shop_entitlements: { features: ['queue', 'requests', 'pos'] },
      shop_my_access: { role: 'owner', perms: ['queue', 'pos'] },
      shop_state: { chairs: [
        { id: 'c-wait', position: 0, barber: 'أحمد', status: 'waiting' },
        { id: 'c-free', position: 1, barber: 'محمد', status: 'free' },
      ], queue: [] },
      shop_desk_info: { name: 'صالون التايملاين', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [], shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-13', sales: { invoices: 0, total: 0 }, bookings: 3, served: 0, waiting: 2, requests: 0, free_slots: 2, next_free: null,
        upcoming: [
          { id: 'next-1', group_id: 'g-next', name: 'كريم القادم', at: nextAt, scheduled: true, status: 'booked', no: 0, services: ['hair'], chair_id: 'c-free', barber: 'محمد', arrival: 'on_way', can_chat: true },
          { id: 'called-1', group_id: 'g-called', name: 'يوسف وصل', at: calledAt, scheduled: false, status: 'called', no: 4, services: ['beard'], chair_id: 'c-wait', barber: 'أحمد', arrival: 'arrived', can_chat: true },
          { id: 'queued-1', group_id: null, name: 'عمر في الدور', at: queuedAt, scheduled: false, status: 'queued', no: 5, services: ['hair'], chair_id: 'c-free', barber: 'محمد', arrival: null, can_chat: false },
        ],
        low_stock: [] },
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
      booking_chat_messages: { messages: [], unread: 0 },
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });

  await openFixture(page, '/barber');
  const home = page.locator('[data-smart-home]');
  const nextCard = home.getByRole('region', { name: 'الزبون القادم' });
  await expect(nextCard.getByText('كريم القادم', { exact: true })).toBeVisible();
  await expect(nextCard.getByText('محمد', { exact: true })).toBeVisible();
  await expect(nextCard.getByText('مؤكد', { exact: true })).toBeVisible();
  await expect(nextCard.getByText('في الطريق', { exact: true })).toBeVisible();
  await expect(nextCard.getByRole('button', { name: 'تواصل مع الزبون' })).toBeVisible();
  // Booked item must never show arrival/start buttons.
  await expect(nextCard.getByRole('button', { name: 'وصل، ابدأ' })).toHaveCount(0);
  await expect(nextCard.getByRole('button', { name: 'ابدأ' })).toHaveCount(0);

  const timeline = home.getByRole('region', { name: 'باقي المواعيد' });
  await expect(timeline.getByText('يوسف وصل', { exact: true })).toBeVisible();
  await expect(timeline.getByText('وصل المحل', { exact: true })).toBeVisible();
  await timeline.getByRole('button', { name: 'وصل، ابدأ' }).click();
  await expect.poll(() => called).toContain('arrived:c-wait');

  await expect(timeline.getByText('عمر في الدور', { exact: true })).toBeVisible();
  await timeline.getByRole('button', { name: 'ابدأ', exact: true }).click();
  await expect.poll(() => called).toContain('start:c-free');

  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await home.evaluate(el => el.getBoundingClientRect().right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
});


test('smart home customization dialog supports keyboard focus, trapping and restoration', async ({ context, page }) => {
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'dash'); }, { id: ID });
  await page.setViewportSize({ width: 375, height: 812 });
  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'keyboard-home', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 100 }],
      shop_entitlements: { features: ['queue', 'requests', 'pos'] },
      shop_my_access: { role: 'owner', perms: ['queue', 'pos'] },
      shop_state: { chairs: [], queue: [] },
      shop_desk_info: { name: 'صالون الاختبار', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [], shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-13', sales: { invoices: 0, total: 0 }, bookings: 0, served: 0, waiting: 0, requests: 0, free_slots: 0, next_free: null, upcoming: [], low_stock: [] },
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: { visible: true, hidden_reasons: [], sub: null, hide: [], order: [], module_hide: [], module_order: [] },
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });

  await openFixture(page, '/barber');
  const trigger = page.getByRole('button', { name: 'تخصيص الرئيسية' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'تخصيص الرئيسية' });
  const close = dialog.getByRole('button', { name: 'إغلاق' });
  await expect(dialog).toBeVisible();
  await expect(close).toBeFocused();

  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'كاملة' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
