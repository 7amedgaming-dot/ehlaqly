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
  // the sideways strip has no links inside, so the strip itself takes keyboard focus
  await expect(page.locator('.signature-shop-wins')).toHaveAttribute('tabindex','0');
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

test('step numbers lift with the strip on hover, and the plan comparison shows ✅ / ❌', async ({page})=>{
  await page.route('**/rest/v1/rpc/plans_public',r=>r.fulfill({json:['system','start','plus','pro','chain','max'].map((key,i)=>({
    key,name:'باقة '+key,tier:i<2?3:1,mode:key==='start'?'simple':'system',features:key==='start'?['requests','stats']:['requests','stats','pos','queue'],month:{egp:100},year:{egp:1000},
  }))}));
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  const steps=page.locator('#barbers .signature-timeline li');
  const lift=(i:number)=>steps.nth(i).locator('.signature-step').evaluate(e=>new DOMMatrix(getComputedStyle(e).transform).f);
  const strip=(i:number)=>steps.nth(i).evaluate(e=>new DOMMatrix(getComputedStyle(e,'::before').transform).a);
  expect(await strip(0)).toBe(0);
  await steps.nth(2).hover();
  await expect.poll(()=>lift(2)).toBe(-8);
  await expect.poll(async()=>[await strip(0),await strip(1),await strip(2),await strip(3)]).toEqual([1,1,1,0]);
  expect(await lift(1)).toBe(0);
  await page.locator('#prices').scrollIntoViewIfNeeded();
  await page.locator('.signature-compare summary').click();
  const cells=await page.locator('.signature-compare td').allInnerTexts();
  expect(cells.length).toBeGreaterThan(0);
  expect(cells.every(c=>/^(✅ متاح|❌ غير متاح)$/.test(c.trim()))).toBe(true);
  expect(cells.some(c=>c.includes('❌'))&&cells.some(c=>c.includes('✅'))).toBe(true);
});

test.describe('on a phone', () => {
  test.use({viewport:{width:375,height:812},hasTouch:true,isMobile:true});
  test('the step numbers lift one after the other by themselves, and stay still with reduced motion', async ({page})=>{
    await page.goto('/');
    const steps=page.locator('#barbers .signature-timeline .signature-step');
    await steps.first().scrollIntoViewIfNeeded();
    const lifted=()=>steps.evaluateAll(els=>els.findIndex(e=>new DOMMatrix(getComputedStyle(e).transform).f<=-7.9));
    for(const i of [0,1,2,3]) await expect.poll(lifted,{intervals:[100]}).toBe(i);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.emulateMedia({reducedMotion:'reduce'});
    expect(await steps.evaluateAll(els=>els.map(e=>getComputedStyle(e).animationName))).toEqual(['none','none','none','none']);
  });
});
