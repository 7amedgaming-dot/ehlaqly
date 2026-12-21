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
  // LP3-08: each audience card carries its steps; six features on show, all twelve behind «See all features»
  await expect(page.locator('#barbers .signature-timeline')).toContainText('Register your shop');
  await expect(page.locator('#customers .signature-timeline')).toContainText('Choose a barber');
  await expect(page.locator('.signature-feature:visible')).toHaveCount(6);
  await page.getByText('See all features').click();
  await expect(page.locator('.signature-feature:visible')).toHaveCount(12);
  await expect(page.locator('.signature-faq details')).toHaveCount(5);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.setViewportSize({width:1440,height:900});
  await expect(page.locator('#signature-nav')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});


test('eight genuine component previews are read-only and isolated', async ({page})=>{
 await page.goto('/');
 const requests:string[]=[];
 page.on('request',r=>{if(r.url().includes('/rest/v1/')||r.url().includes('/api/'))requests.push(r.url());});
 await page.getByRole('button',{name:'ابدأ معاينة المنتج'}).click();
 const demo=page.getByTestId('signature-product-demo');
 await expect(demo).toBeVisible();
 const checks=[['تطبيق الزبائن','customer','.customer-ticket'],['الرئيسية للحلاق','home','.dash-kpis'],['الحجوزات','requests','.req-card'],['الدور والكراسي','queue','.desk-queue'],['المبيعات','pos','.quick-sale'],['الحسابات','accounts','.receipt-total'],['المخزون','stock','.mg-row'],['إدارة العمال','staff','.receipt']] as const;
 for(const [label,key,selector] of checks){await demo.getByRole('button',{name:label,exact:true}).click();await expect(demo.locator('[data-demo-screen="'+key+'"] '+selector).first()).toBeVisible();}
 await demo.getByRole('button',{name:'المبيعات',exact:true}).click();
 await expect(demo.getByRole('button',{name:'تسجيل عملية البيع'})).toBeDisabled();
 await expect(demo.getByRole('textbox',{name:'المبلغ',exact:true})).toBeDisabled();
 expect(requests.filter(url=>{const name=new URL(url).pathname.split('/').at(-1)||'';return ['shop_','acc_','pos_','staff_','booking_','tickets'].some(prefix=>name.startsWith(prefix));})).toEqual([]);
 await page.setViewportSize({width:375,height:812});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
