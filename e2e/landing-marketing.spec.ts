import { expect, test } from '@playwright/test';

type Offer = { key: string; kind: 'social' | 'bundle'; tier: string; price_egp: number; duration_days: number; ad_value_egp: number | null };
const OFFERS: Offer[] = [
  { key: 'social:START', kind: 'social', tier: 'START', price_egp: 1500, duration_days: 30, ad_value_egp: null },
  { key: 'bundle:PRO', kind: 'bundle', tier: 'PRO', price_egp: 15000, duration_days: 30, ad_value_egp: 10000 },
];

// LP3-07: MEDIA ZONE cards from the server price list, a WhatsApp ask with the package and source, no checkout,
// and the click counted as marketing_whatsapp
test('marketing cards ask on WhatsApp and count the click', async ({page}) => {
  await page.route('**/rest/v1/rpc/marketing_offers_public', r => r.fulfill({ json: OFFERS }));
  const beacons: string[] = [];
  page.on('request', r => { if (r.url().endsWith('/api/lp')) beacons.push(r.postData() || ''); });
  await page.goto('/');
  const box = page.locator('#marketing .signature-mz');
  await expect(box.locator('article')).toHaveCount(2);
  await expect(box).toContainText('منفصلة عن باقات احلقلي');
  await expect(box.locator('article').nth(1)).toContainText('منها إعلانات');
  const ask = box.locator('article').first().getByRole('link', { name: 'اطلب على واتساب' });
  await expect(ask).toHaveAttribute('href', /^https:\/\/wa\.me\/\d+\?text=.*START.*ref%3Dlanding/);
  await expect(box.getByRole('button')).toHaveCount(0);
  await page.context().route('https://wa.me/**', r => r.fulfill({ body: 'ok' }));
  await ask.click();
  await expect.poll(() => beacons.some(b => b.includes('"marketing_whatsapp"') && b.includes('"marketing"'))).toBe(true);
});

test('no packages, no cards', async ({page}) => {
  await page.route('**/rest/v1/rpc/marketing_offers_public', r => r.fulfill({ json: [] }));
  await page.goto('/');
  await expect(page.locator('#marketing h2')).toBeVisible();
  await expect(page.locator('#marketing .signature-mz')).toHaveCount(0);
});
