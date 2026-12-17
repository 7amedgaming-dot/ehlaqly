import { expect, test } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { openFixture, useFixture as setupTestRoutes } from './fixtures';

const platform = { role:'super_admin', perms:['stats'], aal:'aal2', mfa_enrolled:true, mfa_required:true, aal_ok:true, recent_mfa:true };
const plans = [
  {key:'start',name:'Basic',mode:'simple',tier:3,features:['requests','stats']},
  {key:'system',name:'System',mode:'system',tier:2,features:['pos','queue','accounts','reports','stock','staff']},
  {key:'pro',name:'Pro',mode:'system',tier:2,features:['requests','pos','queue','accounts','reports','stock','staff']},
  {key:'chain',name:'Business',mode:'system',tier:1,features:['requests','pos','queue','accounts','reports','stock','staff','customers','custom']},
];
test('barber preview shows invoices, customers, services, custom and shop sections read-only with no calls', async ({context,page})=>{
  const calls:string[]=[];
  await setupTestRoutes(context,'admin',(name,route)=>{
    calls.push(name);
    if(name==='platform_me')return route.fulfill({json:platform});
    if(name==='plans_public')return route.fulfill({json:plans});
    if(Object.hasOwn(adminReplies,name))return route.fulfill({json:adminReplies[name]});
  });
  await openFixture(page,'/admin/preview/barber');
  const desk=page.getByTestId('barber-role-preview');
  await desk.waitFor();
  await page.locator('select.input').selectOption('chain');
  const start=calls.length;
  const open=async(label:string)=>{
    await desk.locator('.desk-nav').getByRole('button',{name:label,exact:true}).click();
    await expect(desk.getByText('معاينة تفاصيل هذا القسم لم تكتمل بعد.')).toHaveCount(0);
  };
  await open('الفواتير');
  await expect(desk.locator('#print-receipt')).toBeVisible();
  await expect(desk.getByRole('button',{name:'الغي الفاتورة'})).toHaveCount(0);
  await open('الزباين');
  await expect(desk.locator('button.mg-row:disabled')).toHaveCount(2);
  await open('الخدمات');
  await expect(desk.locator('button.mg-row:disabled')).toHaveCount(2);
  await open('تخصيص');
  await expect(desk.getByRole('button',{name:'احفظ التخصيص'})).toBeDisabled();
  await open('إعدادات المحل');
  await expect(desk.locator('button.mg-row:disabled').first()).toBeVisible();
  expect(calls.slice(start).filter(n=>n!=='whoami'&&n!=='platform_me')).toEqual([]);
});
test('admin header opens isolated previews, switches plan, and returns without changing session', async ({context,page})=>{
  const calls:string[]=[];
  await setupTestRoutes(context,'admin',(name,route)=>{
    calls.push(name);
    if(name==='platform_me')return route.fulfill({json:platform});
    if(name==='plans_public')return route.fulfill({json:plans});
    if(Object.hasOwn(adminReplies,name))return route.fulfill({json:adminReplies[name]});
  });
  await openFixture(page,'/admin');
  const session=await page.evaluate(()=>JSON.parse(localStorage.getItem('ehlaqly-auth')||'{}').user.id);
  await page.locator('.role-switch a[href="/admin/preview/barber"]').click();
  await expect(page.getByTestId('barber-role-preview')).toBeVisible();
  await expect(page.getByTestId('admin-preview-banner')).toBeVisible();
  await page.getByTestId('barber-role-preview').waitFor();
  const previewCalls=calls.length;
  await page.locator('select.input').selectOption('system');
  await expect(page.getByTestId('barber-role-preview').locator('.desk-nav button').filter({hasText:'الطلبات'})).toHaveCount(0);
  await page.locator('.role-switch a[href="/admin/preview/customer"]').click();
  await expect(page.getByTestId('customer-role-preview')).toBeVisible();
  await page.getByRole('button',{name:'حجوزاتي'}).click();
  await expect(page.getByTestId('preview-empty-bookings')).toBeVisible();
  await expect(page.locator('.customer-ticket')).toHaveCount(0);
  await page.getByRole('button',{name:'حسابي'}).click();
  await expect(page.getByTestId('preview-account')).toBeVisible();
  await expect(page.getByTestId('preview-account').getByRole('button',{name:'تسجيل الخروج'})).toBeDisabled();
  // Phone width: the three tabs stay on one row, the account fills the screen, nothing scrolls sideways (#591).
  const desk=page.viewportSize();
  await page.setViewportSize({width:390,height:844});
  const tops=await page.locator('[data-testid=customer-role-preview] .seg-tabs button').evaluateAll(bs=>bs.map(b=>Math.round(b.getBoundingClientRect().top)));
  expect(tops).toHaveLength(3);
  expect(new Set(tops).size).toBe(1);
  expect((await page.getByTestId('preview-account').boundingBox())!.width).toBeGreaterThan(300);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  if(desk) await page.setViewportSize(desk);
  await page.getByRole('button',{name:'الرئيسية'}).click();
  const card=page.getByTestId('customer-role-preview').locator('.shop-card');
  await card.getByRole('link',{name:/^تفاصيل /}).click();
  await expect(page).toHaveURL(/\/admin\/preview\/customer$/);
  await expect(page.locator('.customer-shop')).toBeVisible();
  await page.getByRole('button',{name:'الرئيسية'}).click();
  await card.getByRole('link',{name:'احجز دورك'}).click();
  await expect(page).toHaveURL(/\/admin\/preview\/customer$/);
  await page.getByRole('button',{name:'التالي: الميعاد'}).click();
  await page.getByRole('button',{name:'التالي: التأكيد'}).click();
  await page.getByRole('button',{name:'تأكيد الحجز'}).click();
  await expect(page.locator('.customer-ticket')).toBeVisible();
  expect(calls.slice(previewCalls).some(n=>/^(shop_(respond|finish|start_next)|book|place_booking|quick_sale)/.test(n))).toBe(false);
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('ehlaqly-auth')||'{}').user.id)).toBe(session);
  await page.locator('a[href="/admin"]').filter({hasText:'العودة للإدارة'}).click();
  await expect(page).toHaveURL(/\/admin$/);
});
test('non-admin and an admin without MFA cannot see preview', async ({browser})=>{
  for(const role of ['customer','admin'] as const){
    const context=await browser.newContext({baseURL:'http://localhost:3179',serviceWorkers:'block'});
    await setupTestRoutes(context,role,(name,route)=>{
      if(name==='platform_me')return route.fulfill({json:{...platform,aal_ok:false}});
    });
    const page=await context.newPage();
    await openFixture(page,'/admin/preview/customer');
    await expect(page.getByRole('alert').filter({hasText:'المعاينة للإدارة فقط'})).toBeVisible();
    await expect(page.getByTestId('customer-role-preview')).toHaveCount(0);
    await context.close();
  }
});
