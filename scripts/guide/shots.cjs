#!/usr/bin/env node
/**
 * Photographs the real app for the user guide and the store listing: phone and computer screens, signed in as each role,
 * on the demo data of local-app.cjs. Run it with both servers up (see README.md here):
 *   node scripts/guide/shots.cjs <out-dir> [name ...]
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');

const APP = 'http://localhost:3178';
const DB = 'http://127.0.0.1:3198';
const [out, ...only] = process.argv.slice(2);
if (!out) { console.error('usage: node scripts/guide/shots.cjs <out-dir> [name ...]'); process.exit(1); }

const to = (css) => async (page) => { await page.locator(css).first().evaluate((e) => window.scrollTo({ top: e.getBoundingClientRect().top + window.scrollY - 80, behavior: 'instant' })); };
const into = (text) => async (page) => { await page.getByText(text).first().evaluate((e) => window.scrollTo({ top: e.getBoundingClientRect().top + window.scrollY - 90, behavior: 'instant' })); };

/** who: demo account ('' = visitor) · tab: barber desk page · section: part of «إعدادات المحل» · act: what to press first */
const shots = (d) => [
  { name: 'landing', url: '/' },
  { name: 'login', url: '/login' },
  { name: 'plans', url: '/barbers', act: into('باقات الظهور والحجز') },
  { name: 'explore', who: 'c1', url: '/explore' },
  { name: 'home', who: 'c1', url: '/' },
  { name: 'shop', who: 'c1', url: `/s/${d.slug.A}` },
  { name: 'book-1', who: 'c1', url: `/s/${d.slug.A}`, act: to('#book') },
  { name: 'book-2', who: 'c1', url: `/s/${d.slug.A}`, act: async (p) => { await to('#book')(p); await p.locator('#book button').filter({ hasText: 'قص شعر' }).first().click(); await p.mouse.wheel(0, 620); } },
  { name: 'reviews', who: 'c1', url: `/s/${d.slug.A}`, act: into('حلاقة ممتازة') },
  { name: 'explore-list', who: 'c1', url: '/explore', act: into('حلاق الميدان') },
  { name: 'ticket-chat', who: 'c1', url: `/r/${d.booked}?chat=1`, act: into('مساء الخير، هكون') },
  { name: 'ticket', who: 'c1', url: `/r/${d.booked}` },
  { name: 'queued', who: 'c5', url: `/r/${d.queued}` },
  { name: 'account-guide', who: 'c1', url: '/account', act: async (p) => { await p.getByText('دليل استخدام احلقلي').first().click(); await p.waitForTimeout(700); await into('دليل خطوة بخطوة')(p); } },
  { name: 'bookings', who: 'c1', url: '/bookings' },
  { name: 'account', who: 'c1', url: '/account' },
  { name: 'settings', who: 'c1', url: '/settings' },
  { name: 'desk-requests', who: 'owner', tab: 'requests', act: into('طلبات جديدة') },
  { name: 'desk-queue', who: 'owner', tab: 'queue' },
  { name: 'desk-pos', who: 'owner', tab: 'pos' },
  { name: 'desk-top', who: 'owner', tab: 'dash', top: true },
  { name: 'desk-dash', who: 'owner', tab: 'dash' },
  { name: 'desk-more', who: 'owner', tab: 'dash', act: async (p) => { await p.locator('.desk-nav .more-btn').click(); await p.waitForTimeout(700); await into('أقسام المحل')(p); } },
  { name: 'desk-log', who: 'owner', tab: 'log' },
  { name: 'desk-stats', who: 'owner', tab: 'stats' },
  { name: 'desk-accounts', who: 'owner', tab: 'accounts' },
  { name: 'desk-report', who: 'owner', tab: 'report' },
  { name: 'desk-invoices', who: 'owner', tab: 'invoices' },
  { name: 'desk-customers', who: 'owner', tab: 'customers' },
  { name: 'desk-services', who: 'owner', tab: 'services' },
  { name: 'desk-products', who: 'owner', tab: 'products' },
  { name: 'desk-marketing', who: 'owner', tab: 'marketing' },
  { name: 'desk-shop', who: 'owner', tab: 'shop' },
  ...Object.entries({ plan: 'اختار الباقة', team: 'فريق المحل', offers: 'ابعت عرض لزباينك', qr: 'QR على باب المحل', reviews: 'تقييمات الزباين', audit: 'سجل العمليات' })
    .map(([s, title]) => ({ name: `shop-${s}`, who: 'owner', tab: 'shop', section: s, act: into(title) })),
  { name: 'basic-requests', who: 'basic', tab: 'requests', act: into('طلبات جديدة') },
  { name: 'pc-dash', who: 'owner', tab: 'dash', pc: true, top: true },
  { name: 'pc-requests', who: 'owner', tab: 'requests', pc: true, act: into('طلبات جديدة') },
  { name: 'pc-queue', who: 'owner', tab: 'queue', pc: true },
  { name: 'pc-report', who: 'owner', tab: 'report', pc: true },
  ...['home', 'shops', 'crm', 'accounts', 'bookings', 'payments', 'books', 'marketing', 'notices', 'help', 'security'].map((s) => ({ name: `admin-${s}`, who: 'admin', url: `/admin#${s}`, pc: true })),
];

const b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
async function photograph(browser, d, shot) {
  const uid = d.users[shot.who];
  const ctx = await browser.newContext(shot.pc
    ? { viewport: { width: 1360, height: 850 }, deviceScaleFactor: 2, locale: 'ar-EG', timezoneId: 'Africa/Cairo', serviceWorkers: 'block' }
    : { viewport: { width: 390, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'ar-EG', timezoneId: 'Africa/Cairo', serviceWorkers: 'block' });
  const exp = Math.floor(Date.now() / 1000) + 3600;
  await ctx.addInitScript(({ uid, exp, token, shot, shops }) => {
    sessionStorage.setItem('ehlaqly:location-later', '1');
    localStorage.setItem('ehlaqly:play-banner-off', '1');
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    if (shot.section) sessionStorage.setItem('ehlaqly:shop-section', shot.section);
    for (const t of ['requests', 'queue', 'pos', 'dash', 'accounts', 'report', 'customers', 'services', 'products', 'shop', 'more', 'log', 'stats', 'invoices']) localStorage.setItem(`ehlaqly:hint:v1:${t}`, '1');
    if (!uid) return;
    localStorage.setItem('ehlaqly-auth', JSON.stringify({ access_token: token, refresh_token: 'demo', expires_at: exp, token_type: 'bearer', user: { id: uid, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }));
    localStorage.setItem('ehlaqly:app', JSON.stringify({ v: 1, me: { loggedIn: true, role: shot.who === 'admin' ? 'admin' : shot.tab ? 'barber' : 'customer', name: '', phone: '' }, location: { lat: 29.962, lng: 31.258, label: 'المعادي', source: 'gps' }, locationSet: true }));
    for (const s of shops) {
      localStorage.setItem(`ehlaqly:tour:v1:${s}`, 'seen');
      if (shot.tab) localStorage.setItem(`ehlaqly:desk-tab:${s}`, shot.tab);
    }
  }, { uid, exp, token: `${b64({ alg: 'none' })}.${b64({ sub: uid, exp })}.demo`, shot, shops: Object.values(d.shops) });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP + (shot.url ?? '/barber'), { waitUntil: 'load' });
  await page.waitForTimeout(3500);   // first data, then the entry motion
  if (shot.tab && !shot.top) await page.evaluate(() => {   // past the shop card, to the page itself
    const alerts = document.querySelector('.desk-alerts');
    if (alerts) window.scrollTo({ top: alerts.getBoundingClientRect().bottom + window.scrollY - 80, behavior: 'instant' });
  });
  await page.waitForTimeout(600);
  if (shot.act) { await shot.act(page); await page.waitForTimeout(900); }
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(out, `${shot.name}.png`) });
  await ctx.close();
  return errors;
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const d = await (await fetch(`${DB}/health`)).json();
  const list = shots(d).filter((s) => !only.length || only.includes(s.name));
  const browser = await chromium.launch();
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let s = list.shift(); s; s = list.shift()) {
      try { const e = await photograph(browser, d, s).catch(() => photograph(browser, d, s)); console.log(`${s.name}${e.length ? `  page error: ${e[0].slice(0, 160)}` : ''}`); }
      catch (e) { console.log(`${s.name}  FAILED: ${e.message.split('\n')[0]}`); process.exitCode = 1; }
    }
  }));
  await browser.close();
})();
