import { expect, test, type Page } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { ID, openFixture, useFixture } from './fixtures';

// Two layout faults seen on the live site with real data (2026-12-22).
/** How far the children stick out of their box, in pixels. */
const spill = (page: Page, box: string, child: string) => page.evaluate(([b, c]) => Math.max(...[...document.querySelectorAll(b)].flatMap((el) => {
  const r = el.getBoundingClientRect();
  return [...el.querySelectorAll(c)].map((x) => { const k = x.getBoundingClientRect(); return Math.max(r.left - k.left, k.right - r.right); });
})), [box, child]);

test('shop follow-up board keeps a long unbroken address inside its column', async ({ context, page }) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['stats', 'shops.read', 'shops.edit'], aal: 'aal2', mfa_enrolled: true, mfa_required: false, aal_ok: true, recent_mfa: true } });
    if (name === 'admin_crm_staff') return route.fulfill({ json: [] });
    if (name === 'admin_crm') return route.fulfill({ json: { counts: { incomplete: 1 }, due: 0, items: [{ id: ID, name: 'صالون', area: 'شارع-طويل-من-غير-مسافات-'.repeat(4), owner: 'مالك', phone: null, stage: 'incomplete', priority: 'normal', owner_staff: null, owner_staff_name: null, next_follow_up: null, lost_reason: null, last_note: null }] } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await openFixture(page, '/admin#crm');
  await expect(page.locator('.crm-card')).toBeVisible();
  expect(await spill(page, '.crm-col', '.crm-card, .crm-card *')).toBeLessThanOrEqual(0);
});

for (const lang of ['ar', 'en']) {
  test(`admin role switch stays inside the customer side bar (${lang})`, async ({ context, page }) => {
    await page.setViewportSize({ width: 1366, height: 800 });
    await useFixture(context, 'admin');
    await context.addInitScript((l) => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'light', style: 'glass', look: 2, lang: l })), lang);
    await openFixture(page, '/account');
    await expect(page.locator('.c-top .role-switch')).toContainText(lang === 'en' ? 'Customer' : 'زبون'); // English loads after the first paint
    expect(await spill(page, '.c-top', '.role-switch, .role-switch a')).toBeLessThanOrEqual(0);
  });
}

for (const lang of ['ar', 'en']) {
  test(`barber header keeps the role switch and sign-out inside on a phone (${lang})`, async ({ context, page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await useFixture(context, 'admin');
    await context.addInitScript((l) => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'light', style: 'glass', look: 2, lang: l })), lang);
    await openFixture(page, '/barber');
    await expect(page.locator('.dash-head .role-switch')).toContainText(lang === 'en' ? 'Customer' : 'زبون');
    await expect(page.locator('.dash-head > .row > .btn')).toBeVisible();
    expect(await spill(page, '.dash-head', '.role-switch, .role-switch a, .btn')).toBeLessThanOrEqual(0);
  });
}

test('a wrong link opens in the glass look, dark mode and the chosen language', async ({ context, page }) => {
  await useFixture(context, 'customer');
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { name: 'الصفحة دي مش موجودة' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-style', 'glass');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const ink = () => page.locator('h1').evaluate((el) => getComputedStyle(el).color);
  expect(await ink()).toBe('rgb(12, 32, 63)');
  await page.evaluate(() => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'dark', style: 'glass', look: 2, lang: 'en' })));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('h1')).not.toContainText('الصفحة');
  expect(await ink()).toBe('rgb(244, 247, 255)');
});

test('white and navy button text stays readable in dark mode', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'dark', style: 'glass', look: 2, lang: 'ar' })));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // «سجل محلك الآن» on the navy panel: navy text needs its white background
  const cta = page.locator('.signature-audience.barbers .btn.ghost').first();
  await expect(cta).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(cta).toHaveCSS('background-image', 'none');
  // «اقبل» and «خلص واعمل الفاتورة»: white text on a solid green, contrast 4.5 or more
  const contrast = await page.evaluate(() => ['btn big-ok', 'btn ok', 'ia ok'].map((name) => {
    const b = document.createElement('button'); b.className = name; document.body.append(b);
    const s = getComputedStyle(b); const lum = (c: string) => { const [r, g, bl] = c.match(/\d+/g)!.map((v) => { const x = Number(v) / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
    const v = (lum(s.color) + 0.05) / (lum(s.backgroundColor) + 0.05); b.remove(); return v;
  }));
  for (const v of contrast) expect(v).toBeGreaterThanOrEqual(4.5);
});
