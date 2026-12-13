import { expect, test } from '@playwright/test';

test('signature landing preserves the booking scene, navigation, preferences and journeys', async ({page}) => {
  await page.setViewportSize({width:375,height:812});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'حلاقتك أسهل.. وشغلك أذكى.',exact:true})).toBeVisible();
  await expect(page.getByTestId('hero-booking-animation')).toBeVisible();
  await page.getByRole('button',{name:'القائمة',exact:true}).click();
  await expect(page.locator('#signature-nav')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#signature-nav')).toBeHidden();
  await page.getByRole('button',{name:'تبديل الوضع الليلي والفاتح'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.getByRole('button',{name:'تغيير اللغة إلى الإنجليزية'}).click();
  await expect(page.locator('html')).toHaveAttribute('dir','ltr');
  await expect(page.getByRole('heading',{name:'Easier haircuts. Smarter business.'})).toBeVisible();
  await page.getByRole('button',{name:'Barber journey'}).click();
  await expect(page.locator('.signature-timeline')).toContainText('Register your shop');
  await expect(page.locator('.signature-feature')).toHaveCount(12);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.setViewportSize({width:1440,height:900});
  await expect(page.locator('#signature-nav')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
