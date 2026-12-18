import { expect, test } from '@playwright/test';

// LP3-05: real shops only. Counts under the floor come back null and stay hidden; no consenting shop → no section.
test('landing shows consenting shops and hides counts under the floor', async ({page}) => {
  await page.route('**/rest/v1/rpc/landing_proof', route => route.fulfill({json:{shops:null, areas:null,
    cards:[{slug:'fixture', name:'صالون الاختبار', area:'المعادي', photo:'/icon.svg'}]}}));
  await page.goto('/');
  const sec=page.locator('#real-shops');
  await expect(sec.getByRole('heading',{name:'محلات على احلقلي'})).toBeVisible();
  await expect(sec.getByRole('link',{name:/صالون الاختبار/})).toHaveAttribute('href','/s/fixture');
  await expect(sec.locator('.signature-proof-counts')).toHaveCount(0);
});

test('landing shows the counts once over the floor and nothing when there is nothing real', async ({page}) => {
  let reply: unknown = {shops:24, areas:3, cards:[]};
  await page.route('**/rest/v1/rpc/landing_proof', route => route.fulfill({json:reply}));
  await page.goto('/');
  await expect(page.locator('#real-shops .signature-proof-counts')).toContainText('٢٤');
  reply = {shops:null, areas:null, cards:[]};
  const answered=page.waitForResponse(r=>r.url().includes('/rpc/landing_proof'));
  await page.reload();
  await answered;
  await expect(page.locator('#real-shops')).toHaveCount(0);
});
