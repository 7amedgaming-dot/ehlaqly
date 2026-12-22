import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

test('owner can order from six offers, inspect the WhatsApp link and refresh payment status', async ({ context, page }) => {
  const requests: unknown[] = [];
  let placed = false;
  const offers = ['social','bundle'].flatMap(kind => ['START','GROWTH','PRO'].map((tier,i) => ({
    key: kind + ':' + tier, kind, tier, price_egp: 1411 + i, duration_days: 30, ad_value_egp: kind === 'bundle' ? 977 + i : null,
  })));
  const order = { ...offers[0], id: 'order-1', ref: 'MZ-128', status: 'new', payment_status: 'unpaid' };
  await page.setViewportSize({ width: 375, height: 812 });
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'marketing_order_create') {
      const args = route.request().postDataJSON();
      requests.push(args);
      placed = true;
      return route.fulfill({ json: order });
    }
    const replies: Record<string, unknown> = {
      marketing_offers_list: offers, my_marketing_orders: placed ? [{ ...order, status: 'in_progress', payment_status: 'paid' }] : [],
      my_shops: [{ id: ID, slug: 'basic-shop', name: 'صالون أساسي', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'start', tier: 3, mode: 'simple', plan_name: 'start', used: 2, limit: 30 }],
      shop_entitlements: { features: ['requests', 'stats'] },
      shop_my_access: { role: 'owner', perms: ['requests'] },
      shop_state: { chairs: [], queue: [] },
      shop_desk_info: { name: 'صالون أساسي', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [], desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-12', sales: { invoices: 0, total: 0 }, bookings: 1, served: 2, waiting: 0, requests: 1, free_slots: 4, next_free: null,
        upcoming: [], low_stock: [] },
      shop_report: { customers: 2, income: 300, app_bookings: 1, no_shows: 0 },
      shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  await expect(page.getByRole('heading', { name: /طلبات جديدة/ })).toBeVisible();
  await page.getByRole('button', { name: 'المزيد' }).click();
  // owner 2026-12-22: «سوّق لمحلك» opens the marketing page; one package type at a time
  await page.getByRole('button', { name: 'سوّق لمحلك' }).filter({ visible: true }).first().click();
  const buttons = page.getByRole('button', { name: 'اطلب الباقة' });
  await page.getByRole('button', { name: 'تسويق شامل + إعلانات' }).click();
  await expect(buttons).toHaveCount(3);
  await expect(page.getByText(/منها إعلانات/)).toHaveCount(3);
  await expect(page.getByText(/منها إعلانات.*(977|٩٧٧)/)).toBeVisible();
  await page.getByRole('button', { name: 'إدارة الصفحات' }).click();
  await expect(buttons).toHaveCount(3);
  await expect(page.getByText(/سعر نهائي/)).toHaveCount(3);
  await buttons.first().click();
  const mine = page.getByRole('region', {name:'طلباتي التسويقية'});
  await expect(mine).toContainText(order.ref);
  expect(requests).toEqual([{p_shop:ID,p_offer:offers[0].key,p_key:expect.any(String)}]);
  const link = new URL((await mine.getByRole('link').getAttribute('href'))!);
  expect(link.hostname).toBe('wa.me');
  for (const value of ['MZ-128','START','1411','30']) expect(link.searchParams.get('text')).toContain(value);
  await expect(mine.getByRole('button',{name:'الغي الطلب'})).toBeVisible();
  await mine.getByRole('button',{name:'تحديث الطلبات'}).click();
  await expect(mine).toContainText('اتسجل');
  await expect(mine.getByRole('button',{name:'الغي الطلب'})).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('a shop requests promotion at server terms without paying before review', async ({context,page})=>{
  const offers=[{code:'VERIFIED PRO',price:1111,scope:'governorate',badge_days:30,ad_days:14}];
  let placed=false;
  await page.setViewportSize({width:375,height:812});
  await useFixture(context,'barber',(name,route)=>{
    if(name==='promotion_request'){
      expect(route.request().postDataJSON()).toEqual({p_shop:ID,p_code:'VERIFIED PRO',p_identity:'Owner',p_creative:'Test ad'});
      placed=true;return route.fulfill({json:ID});
    }
    const replies:Record<string,unknown>={
      promotion_panel:{offers,eligible:true,can_request:!placed,orders:placed?[{...offers[0],id:ID,ref:1,status:'identity'}]:[]},
      my_shops: [{ id: ID, slug: 'basic-shop', name: 'صالون أساسي', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'start', tier: 3, mode: 'simple', plan_name: 'start', used: 2, limit: 30 }],
      shop_entitlements: { features: ['requests', 'stats'] },
      shop_my_access: { role: 'owner', perms: ['requests'] },
      shop_state: { chairs: [], queue: [] },
      shop_desk_info: { name: 'صالون أساسي', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [], desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-12', sales: { invoices: 0, total: 0 }, bookings: 1, served: 2, waiting: 0, requests: 1, free_slots: 4, next_free: null,
        upcoming: [], low_stock: [] },
      shop_report: { customers: 2, income: 300, app_bookings: 1, no_shows: 0 },
      shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  await expect(page.getByRole('heading', { name: /طلبات جديدة/ })).toBeVisible();
  await page.getByRole('button', { name: 'المزيد' }).click();
  await page.getByText('وثّق وروّج لمحلك',{exact:true}).first().click();
  await page.getByRole('button',{name:'طلب المراجعة'}).click();
  await page.getByLabel(/اسم المسؤول وصفته/).fill('Owner');
  await page.getByLabel('نص الإعلان').fill('Test ad');
  await page.getByRole('button',{name:'إرسال للمراجعة'}).click();
  await expect(page.getByText(/مراجعة الهوية ·/)).toBeVisible();
  await expect(page.getByLabel('صورة التحويل (مطلوبة)')).toHaveCount(0);
});

test('a reserved promotion asks for the transfer proof and a paid one shows its live badge and ad', async ({context,page})=>{
  const base={code:'VERIFIED PRO',price:1111,scope:'governorate',badge_days:30,ad_days:14,shop_name:'صالون أساسي',identity_note:'Owner',
    creative:'Test ad',gov_name:'السويس',created_at:'2026-12-12T10:00:00Z',reason:null,served:0};
  const soon=new Date(Date.now()+10*86400000).toISOString();
  const orders=[
    {...base,id:'00000000-0000-0000-0000-0000000000a1',ref:7,status:'reserved',badge_end:null,ad_end:null,ad_live:false,badge_live:false},
    {...base,id:'00000000-0000-0000-0000-0000000000a2',ref:8,status:'live',badge_end:soon,ad_end:soon,ad_live:true,badge_live:true,served:42},
  ];
  await page.setViewportSize({width:375,height:812});
  await useFixture(context,'barber',(name,route)=>{
    const replies:Record<string,unknown>={
      promotion_panel:{offers:[base],eligible:true,can_request:false,social:null,orders,
        targets:{name:'احلقلي',accounts:[{number:'01000000000',vodafone:true,instapay:false}]}},
      my_shops: [{ id: ID, slug: 'basic-shop', name: 'صالون أساسي', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'start', tier: 3, mode: 'simple', plan_name: 'start', used: 2, limit: 30 }],
      shop_entitlements: { features: ['requests', 'stats'] },
      shop_my_access: { role: 'owner', perms: ['requests'] },
      shop_state: { chairs: [], queue: [] },
      shop_desk_info: { name: 'صالون أساسي', area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_requests: [], shop_accepted: [], desk_favorites_get: [],
      shop_dashboard: { day: '2026-12-12', sales: { invoices: 0, total: 0 }, bookings: 1, served: 2, waiting: 0, requests: 1, free_slots: 4, next_free: null,
        upcoming: [], low_stock: [] },
      shop_report: { customers: 2, income: 300, app_bookings: 1, no_shows: 0 },
      shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  await expect(page.getByRole('heading', { name: /طلبات جديدة/ })).toBeVisible();
  await page.getByRole('button', { name: 'المزيد' }).click();
  await page.getByText('وثّق وروّج لمحلك',{exact:true}).first().click();
  // Reserved: the price set at review and the transfer proof, which is required.
  await expect(page.getByText(/جاهز للدفع ·/)).toBeVisible();
  await expect(page.getByLabel('صورة التحويل (مطلوبة)')).toHaveCount(1);
  // Paid: badge and ad active, with the times the ad was served.
  await expect(page.getByText(/تم التفعيل ·/)).toBeVisible();
  await expect(page.getByText(/التوثيق · نشط/)).toBeVisible();
  await expect(page.getByText(/الإعلان نشط/)).toContainText(/42|٤٢/);
  // One request at a time: no new request while these are open.
  await expect(page.getByRole('button',{name:'طلب المراجعة'})).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
