import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

test('smart home uses real upcoming and chair state, with responsive layout', async ({ context, page }) => {
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'dash'); }, { id: ID });
  await page.setViewportSize({ width: 375, height: 812 });
  const next = new Date(Date.now() + 20 * 60_000).toISOString();
  const later = new Date(Date.now() + 60 * 60_000).toISOString();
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
      shop_requests: [], shop_accepted: [
        { id: 'next', group_id: '11111111-1111-4111-8111-111111111111', booking_no: 201, no: null, name: 'زبون قادم', phone: '01000000001',
          services: ['hair'], price: 100, status: 'booked', scheduled_at: next, accepted_at: new Date().toISOString(), arrival: 'on_way',
          can_chat: true, assigned_barber: null, preferred_barber: 'أحمد', assigned_chair_id: null, assigned_chair_status: null, can_start: false },
        { id: 'later', group_id: '22222222-2222-4222-8222-222222222222', booking_no: 202, no: null, name: 'زبون تالي', phone: '01000000002',
          services: ['hair'], price: 100, status: 'booked', scheduled_at: later, accepted_at: new Date().toISOString(), arrival: 'none',
          can_chat: false, assigned_barber: 'محمد', preferred_barber: null, assigned_chair_id: null, assigned_chair_status: null, can_start: false },
        { id: 'called', group_id: '33333333-3333-4333-8333-333333333333', booking_no: 203, no: 5, name: 'زبون وصل', phone: '01000000003',
          services: ['hair'], price: 100, status: 'called', scheduled_at: new Date(Date.now() - 5 * 60_000).toISOString(), accepted_at: new Date().toISOString(), arrival: 'arrived',
          can_chat: true, assigned_barber: 'علي', preferred_barber: null, assigned_chair_id: 'waiting-chair', assigned_chair_status: 'waiting', can_start: true },
        { id: 'restricted', group_id: '44444444-4444-4444-8444-444444444444', booking_no: 204, no: 6, name: 'حجز غير مسموح', phone: '01000000004',
          services: ['hair'], price: 100, status: 'called', scheduled_at: null, accepted_at: new Date().toISOString(), arrival: 'none',
          can_chat: false, assigned_barber: 'محمد', preferred_barber: null, assigned_chair_id: 'other-chair', assigned_chair_status: 'waiting', can_start: false },
      ], shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-12', sales: { invoices: 0, total: 0 }, bookings: 2, served: 1, waiting: 0, requests: 1, free_slots: 3, next_free: null,
        upcoming: [],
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
  await expect(nextCard.getByText(/فاضل حوالي/)).toBeVisible();
  await expect(nextCard.getByText('أحمد')).toBeVisible();
  await expect(nextCard.getByRole('button', { name: 'رسايل' })).toBeVisible();
  await expect(home.getByRole('region', { name: 'باقي المواعيد' }).getByText('زبون تالي', { exact: true })).toBeVisible();
  await expect(home.getByText('زبون قادم', { exact: true })).toHaveCount(1);
  const calledRow = home.locator('[data-home-booking="called"]');
  await expect(calledRow.getByText('علي')).toBeVisible();
  await expect(calledRow.getByRole('button', { name: 'وصل، ابدأ' })).toBeVisible();
  await expect(calledRow.getByRole('button', { name: 'رسايل' })).toBeVisible();
  const restrictedRow = home.locator('[data-home-booking="restricted"]');
  await expect(restrictedRow.getByRole('button', { name: 'وصل، ابدأ' })).toHaveCount(0);
  await expect(restrictedRow.getByRole('button', { name: 'رسايل' })).toHaveCount(0);
  const laterRow = home.locator('[data-home-booking="later"]');
  await expect(laterRow.getByText('محمد')).toBeVisible();
  await expect(laterRow.getByRole('button', { name: 'رسايل' })).toHaveCount(0);
  const chairs = home.getByRole('region', { name: 'الكراسي', exact: true });
  await expect(chairs.getByText('استراحة', { exact: true })).toBeVisible();
  await expect(chairs.getByText('خارج الخدمة', { exact: true })).toBeVisible();
  await expect(home.getByRole('region', { name: 'محتاج اهتمامك' }).getByText(/شامبو/)).toBeVisible();
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await home.evaluate(el => el.getBoundingClientRect().right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await nextCard.getByRole('button', { name: 'الحجوزات المؤكدة' }).click();
  await expect(page.getByRole('heading', { name: /طلبات جديدة/ })).toBeVisible();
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
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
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
