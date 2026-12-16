import { expect, test } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { openFixture, useFixture as setupTestRoutes } from './fixtures';

const platform = { role:'super_admin', perms:['stats'], aal:'aal2', mfa_enrolled:true, mfa_required:true, aal_ok:true, recent_mfa:true };
const plans = [
  {key:'start',name:'Basic',mode:'simple',tier:3,features:['requests','stats']},
  {key:'system',name:'System',mode:'system',tier:2,features:['pos','queue','accounts','reports','stock','staff']},
  {key:'pro',name:'Pro',mode:'system',tier:2,features:['requests','pos','queue','accounts','reports','stock','staff']},
];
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
  await page.getByRole('button',{name:'الرئيسية'}).click();
  await page.getByRole('button',{name:'معاينة الحجز'}).click();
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
