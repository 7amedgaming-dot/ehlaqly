import { expect, test } from '@playwright/test';
import { openFixture, useFixture } from './fixtures';
import { adminReplies } from './admin-fixtures';

// R24.4: the count of questions, how they ended, and the engines; it says when it can't be read.
const stats = (from: string, to: string) => ({ from, to, days: 14, bucket: 'day', shops: 60, shops_live: 50, shops_pending: 0, shops_trial: 30, shops_paying: 18, shops_new: 3, customers: 1200, customers_new: 40,
  bookings: 300, accepted: 250, rejected: 20, finished: 220, no_shows: 9, revenue_month_egp: 9000, revenue_period_egp: 4321, payments_waiting: 0, previous: {}, by_day: [], by_period: [], by_area: [] });

for (const [width, lang] of [[320, 'ar'], [1280, 'ar'], [320, 'en']] as const) test(`Hamada usage (${lang}, ${width}px)`, async ({ context, page }) => {
  let broken = false;
  await useFixture(context, 'admin', (name, route) => {
    const args = route.request().postDataJSON() ?? {};
    if (name === 'platform_me') return route.fulfill({ json: { role: 'support', perms: ['stats'], aal_ok: true } });
    if (name === 'admin_stats') return route.fulfill({ json: stats(args.p_from, args.p_to) });
    if (name === 'admin_ai_usage' && broken) return route.fulfill({ status: 500, json: { message: 'x' } });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await context.addInitScript((l) => localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: l === 'ar' ? 'light' : 'dark', style: 'glass', look: 2, lang: l })), lang);
  await page.setViewportSize({ width, height: 900 });
  await openFixture(page, '/admin#home');
  const box = page.locator('#admin-ai');
  await box.locator('summary').click();
  await expect(box).toContainText(lang === 'ar' ? 'كل الأسئلة٢٠٠' : 'All questions200');
  await expect(box).toContainText(lang === 'ar' ? 'ردود محفوظة١٥٠ (٧٥%)' : 'Ready answers150 (75%)');
  await expect(box).toContainText(lang === 'ar' ? '٣٦ رد، ١٣٣٬٣٠٠ توكن' : '36 answers, 133,300 tokens');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.waitForTimeout(800).then(() => box.screenshot({ path: `${process.env.SHOTS}/ai-usage-${lang}-${width}.png` }));
  if (width === 1280) { broken = true; await page.reload(); await expect(box).toContainText('الأرقام مش متاحة دلوقتي.'); }
});
