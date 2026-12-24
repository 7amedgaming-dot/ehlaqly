import { expect, test } from '@playwright/test';
import { adminReplies } from './admin-fixtures';
import { ID, openFixture, useFixture } from './fixtures';

const books = {
  revenue_egp: 1000, revenue_usd: 20, invoices: 1, discounts_egp: 0,
  mrr_egp: 1000, expenses: 0, profit_egp: 1000,
  by_month: [], by_plan: [], by_method: [], shops: {}, unpaid: [],
  overdue: [], expenses_by_category: [], expense_list: [],
};

test('admin finance preserves books route, dates and guards the expense form', async ({ context, page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const writes: object[] = [];
  const ranges: { p_from: string; p_to: string }[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['books'], aal_ok: true } });
    if (name === 'admin_books') {
      ranges.push(route.request().postDataJSON());
      return route.fulfill({ json: books });
    }
    if (name === 'admin_ledger') return route.fulfill({ json: { treasuries: [], entries: [] } });
    if (name === 'admin_expense_add') {
      writes.push(route.request().postDataJSON());
      return pending.then(() => route.fulfill({ json: ID }));
    }
  });
  await page.setViewportSize({ width: 375, height: 900 });
  await openFixture(page, '/admin#books');
  await expect(page.getByRole('button', { name: 'السيستم', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'السيستم المالي لاحلقلي' })).toBeVisible();
  await page.getByRole('tab', { name: 'أمس', exact: true }).click();
  await expect.poll(() => ranges.at(-1)?.p_from === ranges.at(-1)?.p_to).toBe(true);
  await page.getByRole('tab', { name: 'آخر 7 أيام', exact: true }).click();
  await expect.poll(() => {
    const r = ranges.at(-1);
    return r ? (Date.parse(r.p_to) - Date.parse(r.p_from)) / 86400000 : -1;
  }).toBe(6);
  await page.getByRole('tab', { name: 'الشهر ده', exact: true }).click();
  const nav = page.getByRole('group', { name: 'السيستم المالي لاحلقلي' });
  await expect(nav.getByRole('button', { name: 'الملخص', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('textbox', { name: 'المبلغ بالجنيه', exact: true })).toBeHidden();
  await nav.getByRole('button', { name: 'المصاريف', exact: true }).click();
  const amount = page.getByRole('textbox', { name: 'المبلغ بالجنيه', exact: true });
  const add = page.getByRole('button', { name: 'سجّل مصروف', exact: true });
  await expect(amount).toBeVisible();
  await amount.fill('-15');
  await expect(add).toBeDisabled();
  await amount.fill('0');
  await expect(add).toBeDisabled();
  await amount.fill('1.001');
  await expect(add).toBeDisabled();
  await amount.fill('١٢٫٥٠');
  await nav.getByRole('button', { name: 'الملخص', exact: true }).click();
  await expect(amount).toBeHidden();
  await nav.getByRole('button', { name: 'المصاريف', exact: true }).click();
  await expect(amount).toHaveValue('12.50');
  await expect(add).toBeEnabled();
  try {
    await add.click();
    await expect.poll(() => writes.length).toBe(1);
    const saving = page.getByRole('button', { name: 'جاري الحفظ...', exact: true });
    await expect(saving).toBeDisabled();
    await expect(amount).toBeDisabled();
    await saving.evaluate((el: HTMLButtonElement) => el.click());
    expect(writes).toEqual([{ p_category: 'hosting', p_amount: 12.5, p_note: '', p_request: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
  } finally { release(); }
  await expect(page.getByRole('status').filter({ hasText: 'اتسجل المصروف.' })).toBeVisible();
  await expect(amount).toHaveValue('');
  expect(writes).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('an expense receipt is uploaded once, then opened from the list', async ({ context, page }) => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAALklEQVR4nO3NAQ0AAAgDILV/5xvDzUEBOkldmJNVLBaLxWKxWCwWi8VisVj8NF6D6wNNapkOkAAAAABJRU5ErkJggg==';
  const writes: Record<string, unknown>[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['books'], aal_ok: true } });
    if (name === 'admin_books') return route.fulfill({ json: { ...books, expense_list: [
      { id: ID, day: '2026-12-10', category: 'hosting', amount: 250, note: 'Railway', voided_at: null, has_receipt: writes.length > 0 }] } });
    if (name === 'admin_ledger') return route.fulfill({ json: { treasuries: [], entries: [] } });
    if (name === 'admin_expense_receipt_set') { writes.push(route.request().postDataJSON()); return route.fulfill({ json: null }); }
    if (name === 'admin_expense_receipt') return route.fulfill({ json: { mime: 'image/png', image: png } });
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await openFixture(page, '/admin#books');
  await page.getByRole('group', { name: 'السيستم المالي لاحلقلي' }).getByRole('button', { name: 'المصاريف', exact: true }).click();
  await expect(page.getByRole('button', { name: 'شوف الإيصال' })).toHaveCount(0);
  await page.getByLabel('ضيف إيصال').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ p_expense: ID, p_mime: 'image/jpeg', p_image: expect.any(String) });
  await page.getByRole('button', { name: 'شوف الإيصال' }).click();
  await expect(page.getByAltText('صورة إيصال المصروف')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test('the super admin closes a month with a note, then reopens it with a reason; an accountant only reads', async ({ context, page }) => {
  const totals = { revenue: 1000, other: 0, refunds: 0, expenses: 250, fees: 0, result: 750, treasuries: [] };
  const open = { transfers: 0, fixed_due: 0, no_receipt: 2, unassigned: 0, negative: 0 };
  let closed = false, isSuper = true;
  const writes: unknown[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['books'], aal_ok: true } });
    if (name === 'admin_books') return route.fulfill({ json: books });
    if (name === 'admin_ledger') return route.fulfill({ json: { treasuries: [], entries: [] } });
    if (name === 'admin_period_status') return route.fulfill({ json: closed
      ? { closed_until: '2026-11-30', super: isSuper, next: null, closes: [{ id: ID, month: '2026-11-01', note: 'اتراجع', totals, closed_at: '2026-12-02T10:00:00Z', reopened_at: null, reopen_reason: null }] }
      : { closed_until: null, super: isSuper, next: { month: '2026-11-01', totals, open, needs_note: true }, closes: [] } });
    if (name === 'admin_period_close' || name === 'admin_period_reopen') {
      writes.push([name, route.request().postDataJSON()]);
      closed = name === 'admin_period_close';
      return route.fulfill({ json: null });
    }
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await openFixture(page, '/admin#books');
  const nav = page.getByRole('group', { name: 'السيستم المالي لاحلقلي' });
  const box = page.getByRole('region', { name: 'تقفيل الشهر' });
  const dialog = page.getByRole('alertdialog');
  await nav.getByRole('button', { name: 'التقارير', exact: true }).click();
  await expect(box.getByText(/^مصاريف من غير إيصال: [2٢]$/)).toBeVisible();
  await box.getByRole('button', { name: 'اقفل الشهر', exact: true }).click();
  await dialog.getByRole('textbox').fill('اتراجع');
  await dialog.getByRole('button', { name: 'اقفل الشهر', exact: true }).click();
  await expect(box.getByText('2026-11-30')).toBeVisible();
  await box.locator('summary').click();
  await box.getByRole('button', { name: 'افتح الشهر', exact: true }).click();
  await dialog.getByRole('textbox').fill('مصروف ناقص');
  isSuper = false;
  await dialog.getByRole('button', { name: 'افتح الشهر', exact: true }).click();
  await expect(box.getByText('قفل الشهر للمدير العام بس.')).toBeVisible();
  await expect(box.getByRole('button', { name: 'اقفل الشهر', exact: true })).toHaveCount(0);
  expect(writes).toEqual([['admin_period_close', { p_month: '2026-11-01', p_note: 'اتراجع' }], ['admin_period_reopen', { p_month: '2026-11-01', p_reason: 'مصروف ناقص' }]]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test('a supplier is added, then chosen on a new expense and on an old one', async ({ context, page }) => {
  const suppliers: Record<string, unknown>[] = [];
  const saves: Record<string, unknown>[] = [], adds: Record<string, unknown>[] = [], links: Record<string, unknown>[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['books'], aal_ok: true } });
    if (name === 'admin_books') return route.fulfill({ json: { ...books, expense_list: [
      { id: 'a', day: '2026-12-10', category: 'hosting', amount: 250, note: 'Railway', voided_at: null, supplier_id: null }] } });
    if (name === 'admin_ledger') return route.fulfill({ json: { treasuries: [], entries: [] } });
    if (name === 'admin_suppliers') return route.fulfill({ json: { suppliers } });
    if (name === 'admin_supplier_save') {
      saves.push(route.request().postDataJSON());
      suppliers.push({ id: ID, name: 'Railway Corp', contact: 'help@example.com', terms: '', active: true, paid: 250, payments: 1, paid_total: 900, recent: [] });
      return route.fulfill({ json: ID });
    }
    if (name === 'admin_expense_add') { adds.push(route.request().postDataJSON()); return route.fulfill({ json: ID }); }
    if (name === 'admin_expense_supplier_set') { links.push(route.request().postDataJSON()); return route.fulfill({ json: null }); }
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await openFixture(page, '/admin#books');
  const nav = page.getByRole('group', { name: 'السيستم المالي لاحلقلي' });
  await nav.getByRole('button', { name: 'الموردين', exact: true }).click();
  await page.getByRole('button', { name: 'مورد جديد', exact: true }).click();
  await page.getByRole('textbox', { name: 'اسم المورد', exact: true }).fill('Railway Corp');
  await page.getByRole('button', { name: 'احفظ المورد', exact: true }).click();
  await expect(page.getByText('Railway Corp', { exact: true }).first()).toBeVisible();
  expect(saves).toEqual([{ p_id: null, p_name: 'Railway Corp', p_contact: '', p_terms: '', p_request: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await nav.getByRole('button', { name: 'المصاريف', exact: true }).click();
  await page.getByRole('textbox', { name: 'المبلغ بالجنيه', exact: true }).fill('30');
  await page.getByRole('combobox', { name: 'المصروف اتدفع لمين', exact: true }).selectOption(ID);
  await page.getByRole('button', { name: 'سجّل مصروف', exact: true }).click();
  await expect.poll(() => adds.length).toBe(1);
  expect(adds[0]).toMatchObject({ p_amount: 30, p_supplier: ID });
  await page.locator('label', { hasText: 'المورد' }).locator('select').selectOption(ID);
  await expect.poll(() => links).toEqual([{ p_expense: 'a', p_supplier: ID }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test('non-finance admin never loads platform books', async ({ context, page }) => {
  let reads = 0;
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: `custom:${ID}`, perms: ['stats'], aal_ok: true } });
    if (name === 'admin_books') { reads++; return route.fulfill({ json: books }); }
  });
  await openFixture(page, '/admin#books');
  await expect(page.getByRole('button', { name: 'لوحة المعلومات' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: 'السيستم', exact: true })).toHaveCount(0);
  expect(reads).toBe(0);
});

test('refusing a plan payment asks first; cancelling writes nothing', async ({ context, page }) => {
  const writes: object[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (Object.hasOwn(adminReplies, name) && name !== 'admin_pending_payments') return route.fulfill({ json: adminReplies[name] });
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['payments'], aal_ok: true } });
    if (name === 'admin_pending_payments') return route.fulfill({ json: [{ id: ID, shop_id: ID, shop: 'صالون أ', owner_phone: null, plan: 'الأساسي', cycle: 'month',
      egp: 500, method: 'instapay', payer: 'أحمد', ref: '1', submitted_at: '2026-12-10T10:00:00Z', has_receipt: false }] });
    if (name === 'admin_confirm_payment') { writes.push(route.request().postDataJSON()); return route.fulfill({ json: null }); }
  });
  await openFixture(page, '/admin#payments');
  const refuse = page.getByRole('button', { name: 'ما وصلتش · ارفض' });
  const sheet = page.getByRole('alertdialog');
  await refuse.click();
  await expect(sheet).toContainText('صالون أ');
  await sheet.getByRole('button', { name: 'إلغاء' }).click();
  await expect(sheet).toHaveCount(0);
  expect(writes).toEqual([]);
  await refuse.click();
  await sheet.getByRole('button', { name: 'ارفض', exact: true }).click();
  await expect.poll(() => writes).toEqual([{ p_invoice: ID, p_ok: false, p_reason: '' }]);
});

test('treasuries: a failed transfer is retried with the same request id, and an entry is reversed with a reason', async ({ context, page }) => {
  const transfers: { p_request: string }[] = [];
  const reversals: object[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['books'], aal_ok: true } });
    if (name === 'admin_books') return route.fulfill({ json: books });
    if (name === 'admin_ledger') return route.fulfill({ json: {
      treasuries: [{ key: 'unassigned', name: 'غير محددة', kind: 'unassigned', active: true, opened: false, balance: 25000 },
        { key: 't_1', name: 'البنك الأهلي', kind: 'bank', active: true, opened: true, balance: 100050 }],
      entries: [{ id: ID, ref: 7, day: '2026-12-15', kind: 'opening', source_type: null, memo: 'رصيد البداية', reason: null, reversed_by: null,
        lines: [{ account: 'treasury', treasury: 't_1', amount: 100050 }, { account: 'equity:opening', treasury: null, amount: -100050 }] }],
    } });
    if (name === 'admin_ledger_transfer') {
      transfers.push(route.request().postDataJSON());
      return transfers.length === 1 ? route.fulfill({ status: 400, json: { code: 'P0001', message: 'الخزنة مش موجودة أو مقفولة.' } }) : route.fulfill({ json: ID });
    }
    if (name === 'admin_ledger_reverse') { reversals.push(route.request().postDataJSON()); return route.fulfill({ json: ID }); }
  });
  await page.setViewportSize({ width: 375, height: 900 });
  await openFixture(page, '/admin#books');
  await page.getByRole('group', { name: 'السيستم المالي لاحلقلي' }).getByRole('button', { name: 'الخزائن', exact: true }).click();
  const box = page.getByRole('region', { name: 'الخزائن' });
  await expect(box.getByText('١٬٠٠٠٫٥').first()).toBeVisible();
  await box.getByRole('button', { name: 'تحويل بين الخزائن' }).click();
  const save = box.getByRole('button', { name: 'احفظ', exact: true });
  await box.getByLabel('من خزنة', { exact: true }).selectOption('unassigned');
  await box.getByLabel('إلى خزنة', { exact: true }).selectOption('unassigned');
  await box.getByLabel('مبلغ التحويل').fill('٢٥٠');
  await expect(save).toBeDisabled();
  await box.getByLabel('إلى خزنة', { exact: true }).selectOption('t_1');
  await save.click();
  await expect(box.getByRole('alert')).toContainText('مقفولة');
  await save.click();
  await expect(box.getByRole('status')).toContainText('اتسجل في الدفتر.');
  expect(transfers).toHaveLength(2);
  expect(transfers[0]).toMatchObject({ p_from: 'unassigned', p_to: 't_1', p_amount: 250, p_fee: 0 });
  expect(transfers[1].p_request).toBe(transfers[0].p_request);
  await box.getByRole('button', { name: 'اعكس القيد ٧' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByRole('textbox').fill('رقم غلط');
  await dialog.getByRole('button', { name: 'اعكس القيد', exact: true }).click();
  await expect.poll(() => reversals).toEqual([{ p_entry: ID, p_reason: 'رقم غلط' }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('a full refund makes the admin choose: the plan continues or stops now', async ({ context, page }) => {
  const writes: object[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['payments'], aal_ok: true } });
    if (name === 'admin_payments_search') return route.fulfill({ json: { counts: {}, items: [{ id: ID, shop: 'صالون أ', plan: 'الأساسي', cycle: 'month',
      egp: 500, refunded: 0, number: 7, status: 'paid', method: 'instapay', payer: null, ref: null, has_receipt: false, at: '2026-12-10T10:00:00Z' }] } });
    if (name === 'admin_refund_payment') { writes.push(route.request().postDataJSON()); return route.fulfill({ json: {} }); }
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await openFixture(page, '/admin#payments');
  await page.getByRole('button', { name: 'سجّل استرداد', exact: true }).click();
  await page.getByLabel('السبب', { exact: true }).fill('طلب صاحب المحل');
  const save = page.getByRole('button', { name: 'سجّل الاسترداد', exact: true });
  await save.click();
  await expect(page.getByText('اختار الاشتراك يكمل ولا يقف.')).toBeVisible();
  await page.getByLabel('يقف دلوقتي').check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await save.click();
  const sheet = page.getByRole('alertdialog');
  await expect(sheet).toContainText('هيقف دلوقتي');
  expect(writes).toEqual([]);
  await sheet.getByRole('button', { name: 'سجّل الاسترداد', exact: true }).click();
  await expect.poll(() => writes).toEqual([{ p_invoice: ID, p_egp: 500, p_method: 'vodafone_cash', p_ref: '', p_reason: 'طلب صاحب المحل', p_stop: true }]);
});

test('free days and a shop discount ask first, then write once each', async ({ context, page }) => {
  const writes: object[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'accountant', perms: ['shops.read', 'payments'], aal_ok: true } });
    if (name === 'admin_shop_free_days' || name === 'admin_shop_set_deal') { writes.push(route.request().postDataJSON()); return route.fulfill({ json: null }); }
    if (name === 'admin_shops') return route.fulfill({ json: [(adminReplies.admin_shops as object[])[0]] });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await openFixture(page, '/admin#shops');
  await page.getByText('إجراءات', { exact: true }).click();
  await page.getByRole('button', { name: 'أيام مجانية وخصم' }).click();
  await page.getByLabel('أيام مجانية', { exact: true }).fill('٧');
  await page.getByLabel('السبب', { exact: true }).first().fill('تعويض عن عطل');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'ضيف الأيام' }).click();
  expect(writes).toEqual([]);
  await page.getByRole('alertdialog').getByRole('button', { name: 'ضيف الأيام' }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ p_days: 7, p_reason: 'تعويض عن عطل' });
  await page.getByLabel('الخصم ٪').fill('20');
  await page.getByLabel('كام دفعة شهرية').fill('3');
  await page.getByLabel('السبب', { exact: true }).last().fill('اتفاق خاص');
  await page.getByRole('button', { name: 'احفظ الخصم' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'احفظ الخصم' }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toMatchObject({ p_pct: 20, p_months: 3, p_reason: 'اتفاق خاص' });
});

test('an outside payment needs the exact price, asks first, then writes once', async ({ context, page }) => {
  const writes: Record<string, unknown>[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'accountant', perms: ['shops.read', 'payments'], aal_ok: true } });
    if (name === 'admin_outside_payment_quote') return route.fulfill({ json: { plan_name: 'الأساسي', month: 500, year: 5000, starts_at: '2027-01-05T00:00:00Z', last_paid: null } });
    if (name === 'admin_record_outside_payment') { writes.push(route.request().postDataJSON()); return route.fulfill({ json: { id: ID, number: 12, egp: 500, period_end: '2027-02-05T00:00:00Z' } }); }
    if (name === 'admin_shops') return route.fulfill({ json: [(adminReplies.admin_shops as object[])[0]] });
    if (Object.hasOwn(adminReplies, name)) return route.fulfill({ json: adminReplies[name] });
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await openFixture(page, '/admin#shops');
  await page.getByText('إجراءات', { exact: true }).click();
  await page.getByRole('button', { name: 'دفعة وأيام مجانية وخصم' }).click();
  const save = page.getByRole('button', { name: 'سجّل الدفعة', exact: true });
  await page.getByLabel('المبلغ اللي وصل', { exact: true }).fill('٤٠٠');
  await expect(page.getByText('المبلغ المطلوب')).toBeVisible();
  await expect(save).toBeDisabled();
  await page.getByLabel('المبلغ اللي وصل', { exact: true }).fill('٥٠٠');
  await page.locator('label', { hasText: 'وصلت إزاي' }).locator('select').selectOption('bank');
  await page.getByLabel('رقم التحويل', { exact: true }).fill('BNK-1');
  await page.getByLabel('ملاحظة', { exact: true }).fill('حوّل على حساب البنك');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await save.click();
  const sheet = page.getByRole('alertdialog');
  await expect(sheet).toContainText('الاشتراك هيتجدد');
  expect(writes).toEqual([]);
  await sheet.getByRole('button', { name: 'سجّل الدفعة', exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ p_cycle: 'month', p_method: 'bank', p_egp: 500, p_ref: 'BNK-1', p_note: 'حوّل على حساب البنك', p_key: expect.any(String) });
  await expect(page.getByText('الدفعة اتسجلت')).toBeVisible();
});

test('fixed monthly expenses: a due month is paid once with one request id, a new schedule starts on the 1st', async ({ context, page }) => {
  const month = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }).slice(0, 8) + '01';
  const fixed = {
    today: month, monthly_total: 500, fixed_paid: 0, oneoff_paid: 40,
    unpaid: { overdue: 1, overdue_amount: 500, due_soon: 0, due_soon_amount: 0 },
    schedules: [{ id: ID, name: 'Railway', category: 'hosting', amount: 500, treasury: null, due_day: 31, starts_on: month, remind_days: 3, active: true,
      months: [{ period: month, due: month, status: 'overdue', expense_id: null, paid_amount: null, paid_day: null, skip_reason: null }] }],
  };
  const pays: { p_request: string; p_period: string }[] = [];
  const saves: Record<string, unknown>[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['books'], aal_ok: true } });
    if (name === 'admin_books') return route.fulfill({ json: { ...books, expense_list: [
      { id: 'a', day: month, category: 'hosting', amount: 500, note: 'Railway', voided_at: null, schedule_id: ID },
      { id: 'b', day: month, category: 'tools', amount: 40, note: 'Figma', voided_at: null, schedule_id: null }] } });
    if (name === 'admin_ledger') return route.fulfill({ json: { treasuries: [], entries: [] } });
    if (name === 'admin_expense_schedules') return route.fulfill({ json: fixed });
    if (name === 'admin_expense_schedule_pay') {
      pays.push(route.request().postDataJSON());
      // the first reply is lost: the retry must carry the same request id
      return pays.length === 1 ? route.fulfill({ status: 503, json: { message: 'الشبكة وقعت' } }) : route.fulfill({ json: ID });
    }
    if (name === 'admin_expense_schedule_save') { saves.push(route.request().postDataJSON()); return route.fulfill({ json: ID }); }
  });
  await page.setViewportSize({ width: 375, height: 900 });
  await openFixture(page, '/admin#books');
  await page.getByRole('group', { name: 'السيستم المالي لاحلقلي' }).getByRole('button', { name: 'المصاريف', exact: true }).click();
  // one-off by default; the list filters each kind
  const kind = page.getByRole('group', { name: 'نوع المصروف' });
  await expect(kind.getByRole('button', { name: 'لمرة واحدة', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const list = page.getByRole('group', { name: 'عرض المصاريف' });
  await list.getByRole('button', { name: 'ثابت شهريًا', exact: true }).click();
  await expect(page.getByText('Figma')).toBeHidden();
  await list.getByRole('button', { name: 'لمرة واحدة', exact: true }).click();
  await expect(page.getByText('Figma')).toBeVisible();
  await kind.getByRole('button', { name: 'ثابت شهريًا', exact: true }).click();
  await expect(page.getByText('متأخر', { exact: true })).toBeVisible();
  const pay = page.getByRole('button', { name: 'سجّل الدفع', exact: true });
  await pay.click();
  await expect(page.getByRole('alert').filter({ hasText: 'الشبكة وقعت' })).toBeVisible();
  await pay.click();
  await expect(page.getByRole('status').filter({ hasText: 'اتسجلت الدفعة' })).toBeVisible();
  expect(pays).toHaveLength(2);
  expect(pays[0].p_request).toMatch(/^[0-9a-f-]{36}$/);
  expect(pays[1].p_request).toBe(pays[0].p_request);
  expect(pays[0].p_period).toBe(month);
  // a new schedule: name, amount, due day; the month is sent as its 1st
  await page.getByRole('button', { name: 'مصروف ثابت جديد', exact: true }).click();
  const add = page.getByRole('button', { name: 'ضيف المصروف الثابت', exact: true });
  // the due day starts filled in, so it needs a label that stays visible
  await expect(page.locator('label', { hasText: 'يوم الاستحقاق في الشهر (1–31)' })).toBeVisible();
  await page.getByRole('textbox', { name: 'اسم المصروف', exact: true }).fill('Claude');
  await page.getByRole('textbox', { name: 'المبلغ الشهري بالجنيه', exact: true }).fill('0');
  await expect(add).toBeDisabled();
  await page.getByRole('textbox', { name: 'المبلغ الشهري بالجنيه', exact: true }).fill('1000');
  await page.getByRole('textbox', { name: 'يوم الاستحقاق في الشهر (1–31)', exact: true }).fill('32');
  await expect(add).toBeDisabled();
  await page.getByRole('textbox', { name: 'يوم الاستحقاق في الشهر (1–31)', exact: true }).fill('30');
  await add.click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({ p_id: null, p_name: 'Claude', p_category: 'hosting', p_amount: 1000, p_due_day: 30, p_starts_on: month, p_remind_days: 3 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

// on hold with SUPPLIER_BILLS_ON in AdminBooks.tsx; un-skip together, and drop the «stay hidden» test
test.skip('a supplier bill is entered, then paid in parts; a lost reply is retried with the same request id', async ({ context, page }) => {
  const bill = { id: ID, supplier: 'Railway Corp', ref: 'INV-7', category: 'hosting', note: '', amount: 500, paid: 0, left: 500, due: '2026-12-01', status: 'overdue', void_reason: null, payments: [] as object[] };
  const data = { owed: 500, overdue: 500, overdue_count: 1, suppliers: [{ id: ID, name: 'Railway Corp', owed: 500, overdue: 500 }], bills: [bill] };
  const adds: Record<string, unknown>[] = [], pays: Record<string, unknown>[] = [];
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['books'], aal_ok: true } });
    if (name === 'admin_books') return route.fulfill({ json: books });
    if (name === 'admin_ledger') return route.fulfill({ json: { treasuries: [], entries: [] } });
    if (name === 'admin_suppliers') return route.fulfill({ json: { suppliers: [{ id: ID, name: 'Railway Corp', contact: '', terms: '', active: true, paid: 0, payments: 0, paid_total: 0, recent: [] }] } });
    if (name === 'admin_supplier_bills') return route.fulfill({ json: data });
    if (name === 'admin_supplier_bill_add') { adds.push(route.request().postDataJSON()); return route.fulfill({ json: ID }); }
    if (name === 'admin_supplier_bill_pay') {
      pays.push(route.request().postDataJSON());
      if (pays.length === 1) return route.fulfill({ status: 400, json: { code: 'P0001', message: 'حاول تاني.' } });
      Object.assign(bill, { paid: 200, left: 300, payments: [{ id: 'p', day: '2026-12-24', amount: 200 }] });
      return route.fulfill({ json: ID });
    }
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await openFixture(page, '/admin#books');
  await page.getByRole('group', { name: 'السيستم المالي لاحلقلي' }).getByRole('button', { name: 'الموردين', exact: true }).click();
  await page.getByRole('button', { name: 'فاتورة جديدة', exact: true }).click();
  const save = page.getByRole('button', { name: 'سجّل الفاتورة', exact: true });
  await page.getByRole('combobox', { name: 'مورد الفاتورة', exact: true }).selectOption(ID);
  await page.getByRole('textbox', { name: 'مبلغ الفاتورة بالجنيه', exact: true }).fill('٧٥٫٥');
  await expect(save).toBeDisabled();   // no due date yet
  await page.getByLabel('ميعاد الاستحقاق', { exact: true }).last().fill('2027-01-05');
  await save.click();
  await expect.poll(() => adds.length).toBe(1);
  expect(adds[0]).toMatchObject({ p_supplier: ID, p_amount: 75.5, p_category: 'hosting', p_due: '2027-01-05', p_request: expect.stringMatching(/^[0-9a-f-]{36}$/) });

  const card = page.locator(`[data-bill="${ID}"]`);
  await expect(card.getByText('متأخرة', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'ادفع', exact: true }).click();
  const amount = card.getByRole('textbox', { name: 'هتدفع كام', exact: true }), pay = card.getByRole('button', { name: 'سجّل الدفعة', exact: true });
  await expect(amount).toHaveValue('500');
  await amount.fill('500.01');
  await expect(pay).toBeDisabled();
  await amount.fill('200');
  await pay.click();
  await expect(page.getByRole('alert').filter({ hasText: 'حاول تاني.' })).toBeVisible();
  await pay.click();
  await expect(page.getByRole('status').filter({ hasText: 'الدفعة اتسجلت' })).toBeVisible();
  expect(pays).toHaveLength(2);
  expect(pays[1]).toEqual(pays[0]);
  await expect(card.getByText('باقي ٣٠٠ ج')).toBeVisible();
  await expect(card.getByRole('button', { name: 'الغي الفاتورة', exact: true })).toHaveCount(0);   // it has a payment
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test('supplier bills stay hidden while they are on hold', async ({ context, page }) => {
  let reads = 0;
  await useFixture(context, 'admin', (name, route) => {
    if (name === 'platform_me') return route.fulfill({ json: { role: 'super_admin', perms: ['books'], aal_ok: true } });
    if (name === 'admin_books') return route.fulfill({ json: books });
    if (name === 'admin_ledger') return route.fulfill({ json: { treasuries: [], entries: [] } });
    if (name === 'admin_suppliers') return route.fulfill({ json: { suppliers: [] } });
    if (name === 'admin_supplier_bills') { reads++; return route.fulfill({ json: { owed: 0, overdue: 0, overdue_count: 0, suppliers: [], bills: [] } }); }
  });
  await openFixture(page, '/admin#books');
  await page.getByRole('group', { name: 'السيستم المالي لاحلقلي' }).getByRole('button', { name: 'الموردين', exact: true }).click();
  await expect(page.getByRole('button', { name: 'مورد جديد', exact: true })).toBeVisible();
  await expect(page.getByText('فواتير الموردين', { exact: true })).toHaveCount(0);
  expect(reads).toBe(0);
});
