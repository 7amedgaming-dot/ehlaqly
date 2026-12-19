import { expect, test } from '@playwright/test';

// LP3-03: the barber path — what a shop gets, the real start steps, WhatsApp with ref=landing,
// and «سجّل دلوقتي» from the hero reaching barber sign-up with the ad source kept for the new shop.
test('barber path keeps the source from the hero to barber sign-up', async ({page}) => {
  await page.goto('/?utm_source=e2e_ads&utm_campaign=lp3_03&ref=landing');
  const shops=page.locator('#for-shops');
  await expect(shops.getByRole('heading',{name:'ليه احلقلي لمحلك'})).toBeVisible();
  await expect(shops.locator('figure')).toHaveCount(3);
  await expect(shops.locator('ol > li')).toHaveCount(3);
  await expect(shops.getByRole('link',{name:'سجل محلك الآن'})).toHaveAttribute('href','/login?as=barber');
  await expect(shops.getByRole('link',{name:'كلّمنا على واتساب'})).toHaveAttribute('href',/^https:\/\/wa\.me\/\d+\?text=.*ref%3Dlanding/);
  // owner 2026-12-19: «سجّل دلوقتي» asks the account type first, then the barber sign-in screen
  await page.locator('.signature-hero').getByRole('link',{name:'سجّل دلوقتي'}).click();
  await expect(page).toHaveURL(/\/login\?pick=1$/);
  await page.getByRole('button',{name:/حلاق/}).click();
  await expect(page.getByText('سجّل محلك واستقبل حجوزاتك بسهولة')).toBeVisible();
  expect(JSON.parse(await page.evaluate(()=>sessionStorage.getItem('lp-src'))||'null')).toEqual({utm_source:'e2e_ads',utm_campaign:'lp3_03',ref:'landing'});
});
