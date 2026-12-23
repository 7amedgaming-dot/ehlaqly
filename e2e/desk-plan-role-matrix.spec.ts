import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { ID, openFixture, useFixture as fixture } from './fixtures';

/**
 * Barber Smart Home F: every plan with every shop role. The expected sections are written out here on purpose, not
 * read from desk-access.ts or shop-roles.ts, so a change in those rules has to be made here too.
 * Features: plans.features (20261212000230). Permissions: shop_role_perms (20261212000312).
 */
const SYSTEM = ['pos', 'queue', 'accounts', 'reports', 'money', 'staff', 'stock', 'customers'];
const PLANS = {
  start: { mode: 'simple', tier: 3, features: ['requests', 'stats'] },
  pro: { mode: 'system', tier: 2, features: ['requests', 'stats', 'auto_accept', ...SYSTEM] },
  chain: { mode: 'system', tier: 1, features: ['requests', 'stats', 'auto_accept', ...SYSTEM, 'custom', 'branches'] },
  system: { mode: 'system', tier: 2, features: SYSTEM },
};
const ROLES = {
  owner: ['queue', 'pos', 'crm', 'crm_merge', 'shift', 'shift_reopen', 'reports', 'money', 'audit', 'team', 'settings', 'search'],
  manager: ['queue', 'pos', 'crm', 'shift', 'reports', 'audit', 'search'],
  cashier: ['queue', 'pos', 'crm', 'shift', 'search'],
  accountant: ['shift', 'reports', 'money', 'audit', 'search'],
  barber: ['queue', 'pos', 'search'],
};
type Plan = keyof typeof PLANS;
type Role = keyof typeof ROLES;

/** Sections with a permission behind them, per role, on the plans that have the shop system. */
const OPENS: Record<Role, string[]> = {
  owner: ['الدور', 'بيع', 'الفواتير', 'الحسابات', 'الزباين'],
  manager: ['الدور', 'بيع', 'الفواتير', 'الحسابات', 'الزباين'],
  cashier: ['الدور', 'بيع', 'الفواتير', 'الحسابات', 'الزباين'],
  accountant: ['الحسابات'],
  barber: ['الدور', 'بيع', 'الفواتير'],
};
const EVERYONE = ['التقارير', 'الخدمات', 'المنتجات', 'المشروبات', 'إعدادات المحل'];
const ALL = ['الرئيسية', 'السيستم', 'سيستم المحل', 'الطلبات', 'سجل الطلبات', 'الأرقام', ...OPENS.owner, ...EVERYONE, 'تخصيص', 'سوّق لمحلك'];

function expected(plan: Plan, role: Role) {
  const market = role === 'owner' ? ['سوّق لمحلك'] : [];
  if (plan === 'start') return ['الطلبات', 'سجل الطلبات', 'الرئيسية', 'الأرقام', 'الخدمات', 'إعدادات المحل', ...market];
  const home = plan === 'system' ? ['السيستم'] : ['الطلبات', 'سيستم المحل'];
  return [...home, ...OPENS[role], ...EVERYONE, ...(plan === 'chain' && role === 'owner' ? ['تخصيص'] : []), ...market];
}

/** The phone's bottom bar, in screen order. */
function phoneBar(plan: Plan, role: Role) {
  if (plan === 'start') return ['الطلبات', 'سجل الطلبات', 'المزيد'];
  const sells = role !== 'accountant';
  if (plan === 'system') return sells ? ['السيستم', 'بيع', 'المزيد'] : ['السيستم', 'المزيد'];
  return sells ? ['الطلبات', 'الدور', 'بيع', 'سيستم المحل', 'المزيد'] : ['الطلبات', 'التقارير', 'سيستم المحل', 'المزيد'];
}

async function openDesk(context: BrowserContext, page: Page, plan: Plan, role: Role, saved: string) {
  await context.addInitScript(({ id, saved }) => localStorage.setItem(`ehlaqly:desk-tab:${id}`, saved), { id: ID, saved });
  await fixture(context, 'barber', (name, route) => {
    const { mode, tier, features } = PLANS[plan];
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: role === 'owner', state: 'active',
        plan, tier, mode, plan_name: plan, used: 1, limit: 2000 }],
      shop_entitlements: { features }, shop_my_access: { role, perms: ROLES[role], chair_id: null },
      shop_state: { chairs: [{ id: 'a', position: 0, barber: 'أحمد', status: 'free' }], queue: [] },
      shop_desk_info: { name: 'صالون الاختبار', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_dashboard: { day: '2026-12-23', sales: { invoices: 0, total: 0 }, bookings: 0, served: 0, waiting: 0, requests: 0,
        free_slots: 0, next_free: null, upcoming: [], low_stock: [] },
      shop_requests: [], shop_accepted: [], shop_unbilled_history: { rows: [], hasMore: false }, desk_favorites_get: [],
      shop_home_numbers: null, shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
    };
    // a saved «الحسابات» asks for this before the role arrives; answer like a refusal, not with an empty list
    if (name === 'acc_overview') return route.fulfill({ status: 403, json: { code: '42501', message: 'مش مسموح.', details: null, hint: null } });
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
}

const nav = (page: Page) => page.locator('nav.desk-nav');
const navLabels = (page: Page) => nav(page).locator('button:visible')
  .evaluateAll((buttons) => buttons.map((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim()));

for (const plan of Object.keys(PLANS) as Plan[]) {
  for (const role of Object.keys(ROLES) as Role[]) {
    test(`${plan} plan, ${role}: the desk shows only what the plan and the role open`, async ({ context, page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setViewportSize({ width: 1440, height: 900 });
      await openDesk(context, page, plan, role, 'dash');
      const home = page.locator('[data-smart-home]');
      await expect(home).toBeVisible();
      await expect.poll(async () => (await navLabels(page)).filter((l) => ALL.includes(l)).sort()).toEqual(expected(plan, role).sort());

      // the home's own buttons follow the same rules as the menu
      const system = plan !== 'start';
      await expect(home.getByRole('button', { name: 'فاتورة جديدة' })).toHaveCount(system && role !== 'accountant' ? 1 : 0);
      await expect(home.getByRole('button', { name: 'مصروف جديد' })).toHaveCount(system && role === 'owner' ? 1 : 0);

      await page.setViewportSize({ width: 375, height: 812 });
      await expect.poll(() => navLabels(page)).toEqual(phoneBar(plan, role));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    });
  }
}

/** A page saved on this device before the role changed (or by somebody else on a shared one) must not stay open. */
for (const { role, saved } of [
  { role: 'accountant', saved: 'pos' }, { role: 'accountant', saved: 'queue' }, { role: 'barber', saved: 'accounts' }, { role: 'barber', saved: 'customers' },
] as const) {
  test(`a saved «${saved}» page goes to the home for the ${role}`, async ({ context, page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDesk(context, page, 'pro', role, saved);
    await expect(nav(page).getByRole('button', { name: 'سيستم المحل' })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('[data-smart-home]')).toBeVisible();
  });
}

test('a saved page the role may open stays open', async ({ context, page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDesk(context, page, 'pro', 'cashier', 'pos');
  // the owner's sections are gone only after the role arrived
  await expect.poll(async () => (await navLabels(page)).filter((l) => ALL.includes(l)).sort()).toEqual(expected('pro', 'cashier').sort());
  await expect(nav(page).getByRole('button', { name: 'بيع' })).toHaveAttribute('aria-current', 'page');
});