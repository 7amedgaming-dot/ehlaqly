import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/** Ehlaqly 2.0 «البيع السريع»: the POS opens on a big amount with cash / transfer / credit; credit needs the customer's phone. */
test('the quick sale opens first and records cash, transfer and credit on pos_sell', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  const sold: Record<string, unknown>[] = [];
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'pos'); }, { id: ID });
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'pos_sell') {
      const a = route.request().postDataJSON();
      sold.push(a);
      return route.fulfill({ json: {
        id: `inv-${sold.length}`, no: sold.length, barber: '', customer_name: a.p_name ?? '', customer_phone: a.p_phone ?? null, customer_id: null,
        source: '', items: a.p_lines, discount: 0, total: a.p_lines[0].price, pay_method: a.p_pay, note: '', created_at: new Date().toISOString(),
        ticket_id: null, voided_at: null, void_reason: '',
      } });
    }
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests'] },
      shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
      pos_accounts: [],
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const quick = page.locator('.quick-sale');
  await expect(quick).toBeVisible();
  const record = quick.getByRole('button', { name: 'تسجيل عملية البيع' });
  await expect(record).toBeDisabled();

  await quick.getByLabel('المبلغ').fill('150');
  await quick.getByRole('radio', { name: 'تحويل' }).click();
  await record.click();
  await expect.poll(() => sold.length).toBe(1);
  expect(sold[0]).toMatchObject({ p_pay: 'instapay', p_lines: [{ kind: 'custom', name: 'بيع سريع', price: 150, qty: 1 }] });

  // credit (آجل) asks for the customer's phone first
  await page.getByRole('button', { name: 'بيعة جديدة' }).click();
  const again = page.locator('.quick-sale');
  await again.getByLabel('المبلغ').fill('80');
  await again.getByRole('radio', { name: 'آجل' }).click();
  await again.getByRole('button', { name: 'تسجيل عملية البيع' }).click();
  await expect(again.locator('.err')).toContainText('الآجل لزبون متسجل بس');
  expect(sold).toHaveLength(1);
  await again.getByLabel('رقم الموبايل').fill('01000000001');
  await again.getByRole('button', { name: 'تسجيل عملية البيع' }).click();
  await expect.poll(() => sold.length).toBe(2);
  expect(sold[1]).toMatchObject({ p_pay: 'credit', p_phone: '01000000001' });
  expect(sold[0].p_key).not.toEqual(sold[1].p_key);

  // «إضافة تفاصيل الفاتورة» closes the quick card for the detailed sale
  await page.getByRole('button', { name: 'بيعة جديدة' }).click();
  await page.locator('.quick-sale').getByRole('button', { name: 'إضافة تفاصيل الفاتورة عند الحاجة' }).click();
  await expect(page.locator('.quick-sale')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

/** Ehlaqly 2.0 decision 24: a quick sale with no internet waits on the device and goes once, with the same key, when it is back. */
test('a quick sale made offline is kept and sent once the internet is back', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  let offline = true;
  const sold: Record<string, unknown>[] = [];
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'pos'); }, { id: ID });
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'pos_sell') {
      if (offline) return route.abort('internetdisconnected');
      const a = route.request().postDataJSON();
      sold.push(a);
      return route.fulfill({ json: { id: 'inv-1', no: 1, items: a.p_lines, total: a.p_lines[0].price, pay_method: a.p_pay, created_at: new Date().toISOString() } });
    }
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests'] },
      shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
      pos_accounts: [],
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const quick = page.locator('.quick-sale');
  await quick.getByLabel('المبلغ').fill('90');
  await quick.getByRole('button', { name: 'تسجيل عملية البيع' }).click();
  await expect(quick.getByText(/مستني النت: (1|١) بيع على الجهاز ده./)).toBeVisible();
  expect(sold).toHaveLength(0);

  offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => sold.length).toBe(1);
  expect(sold[0]).toMatchObject({ p_pay: 'cash', p_lines: [{ kind: 'custom', name: 'بيع سريع', price: 90, qty: 1 }] });
  await expect(quick.getByText('مستني النت')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(300);
  expect(sold).toHaveLength(1);
});

/** Ehlaqly 2.0 decision 39: «تراجع» right after a sale voids it (reason «تراجع»); the button goes after a few seconds. */
test('a fresh sale can be taken back for a few seconds only', async ({ context, page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await page.clock.install();
  const voids: Record<string, unknown>[] = [];
  await context.addInitScript(({ id }) => { localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'pos'); }, { id: ID });
  const inv = (a: { p_lines: { price: number }[]; p_pay: string }, n: number) => ({ id: `inv-${n}`, no: n, barber: '', customer_name: '', customer_phone: null, customer_id: null,
    source: '', items: a.p_lines, discount: 0, total: a.p_lines[0].price, pay_method: a.p_pay, note: '', created_at: new Date().toISOString(), ticket_id: null, voided_at: null, void_reason: '' });
  let n = 0;
  await useFixture(context, 'barber', (name, route) => {
    if (name === 'pos_sell') return route.fulfill({ json: inv(route.request().postDataJSON(), ++n) });
    if (name === 'pos_void') { const a = route.request().postDataJSON(); voids.push(a); return route.fulfill({ json: { voided_at: new Date().toISOString(), void_reason: a.p_reason } }); }
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: 'صالون الاختبار', is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 2000 }],
      shop_entitlements: { features: ['pos', 'queue', 'requests'] },
      shop_my_access: { role: 'owner', perms: ['pos', 'queue'] },
      pos_accounts: [],
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const sell = async (amount: string) => {
    const quick = page.locator('.quick-sale');
    await quick.getByLabel('المبلغ').fill(amount);
    await quick.getByRole('button', { name: 'تسجيل عملية البيع' }).click();
  };
  await sell('80');
  await page.getByRole('button', { name: 'تراجع' }).click();
  await expect.poll(() => voids.length).toBe(1);
  expect(voids[0]).toEqual({ p_receipt: 'inv-1', p_reason: 'تراجع' });
  await expect(page.getByText('الفاتورة دي اتلغت')).toBeVisible();

  await page.getByRole('button', { name: 'بيعة جديدة' }).click();
  await sell('60');
  await expect(page.getByRole('button', { name: 'تراجع' })).toBeVisible();
  await page.clock.runFor(11_000);
  await expect(page.getByRole('button', { name: 'تراجع' })).toHaveCount(0);
  expect(voids).toHaveLength(1);
});
