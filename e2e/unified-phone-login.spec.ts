import { expect, test } from '@playwright/test';

test('unified customer entry asks only for phone, OTP, then the details of a new number; quick entry is a guest link', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const sends: object[] = [], verifies: object[] = [];
  await page.route('**/api/auth/unified-phone', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { enabled: true } });
    verifies.push(route.request().postDataJSON());
    return route.fulfill({ json: { step: 'name', proof: 'fixture-proof-not-a-real-capability' } });
  });
  await page.route('**/api/otp/send', async route => {
    if (route.request().method() === 'POST') sends.push(route.request().postDataJSON());
    return route.fulfill({ json: { otp: true, channel: 'beon' } });
  });
  await page.route('**/auth/v1/settings', route => route.fulfill({ json: { external: { google: true } } }));
  await page.goto('/login?as=customer');
  await expect(page.getByRole('link', { name: 'دخول سريع', exact: true })).toHaveAttribute('href', '/explore');
  await page.getByRole('button', { name: 'المتابعة برقم الموبايل', exact: true }).click();
  await expect(page.locator('#unified-phone')).toBeVisible();
  await expect(page.locator('#unified-name')).toHaveCount(0);
  await page.locator('#unified-phone').fill('01001234567');
  await page.getByRole('button', { name: 'متابعة', exact: true }).click();
  await expect(page.locator('#unified-code')).toBeVisible();
  await expect(page.locator('#unified-code')).toHaveAttribute('autocomplete', 'one-time-code');
  await page.locator('#unified-code').fill('123456');
  await expect(page.locator('#unified-name')).toBeVisible();
  expect(sends).toEqual([{ phone: '+201001234567', purpose: 'signup' }]);
  expect(verifies).toEqual([{ action: 'verify', phone: '+201001234567', code: '123456' }]);
  await expect(page.locator('#unified-phone')).toBeDisabled();   // proved already
  await page.locator('#unified-name').fill('عميل اختبار');
  await page.locator('#unified-pass').fill('fixture-pass');
  await page.locator('#unified-again').fill('fixture-pass');
  await expect(page.getByRole('button', { name: 'ابدأ دلوقتي', exact: true })).toBeDisabled();
  await page.locator('#unified-terms').check();
  const customer = page.getByRole('button', { name: /حساب عادي \(زبون\)/ });
  const barber = page.getByRole('button', { name: /حساب حلاق/ });
  await expect(customer).toBeVisible();
  await expect(barber).toBeVisible();
  await barber.click();
  await expect(barber).toHaveAttribute('aria-pressed', 'true');
  await customer.click();
  await expect(customer).toHaveAttribute('aria-pressed', 'true');
  await expect(barber).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'ابدأ دلوقتي', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('a new account asks for type, name, phone, password and repeat, then the code', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const sends: object[] = [], accounts: object[] = [];
  await page.route('**/api/auth/unified-phone', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/otp/send', async route => {
    if (route.request().method() === 'POST') sends.push(route.request().postDataJSON());
    return route.fulfill({ json: { otp: true, channel: 'beon' } });
  });
  await page.route('**/api/account', route => {
    accounts.push(route.request().postDataJSON());
    return route.fulfill({ status: 409, json: { error: 'الرقم ده عليه حساب بالفعل. ادخل بكلمة السر.', exists: true } });
  });
  await page.goto('/login');
  await page.getByRole('button', { name: 'حساب جديد', exact: true }).click();
  const tops = [];
  for (const el of [page.getByRole('group', { name: 'نوع الحساب' }).last(), page.locator('#unified-name'), page.locator('#unified-phone'), page.locator('#unified-pass'), page.locator('#unified-again')]) tops.push((await el.boundingBox())!.y);
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  const send = page.getByRole('button', { name: 'ابعتلي كود على الرقم', exact: true });
  await page.getByRole('button', { name: /حساب حلاق/ }).click();
  await page.locator('#unified-name').fill('حلاق اختبار');
  await page.locator('#unified-phone').fill('01001234567');
  await page.locator('#unified-pass').fill('fixture-pass');
  await page.locator('#unified-again').fill('fixture-other');
  await expect(send).toBeDisabled();
  await page.locator('#unified-terms').check();
  await send.click();
  await expect(page.getByRole('alert').filter({ hasText: 'مش زي بعض' })).toBeVisible();
  expect(sends).toEqual([]);   // no paid message before the form is right
  await page.locator('#unified-again').fill('fixture-pass');
  await send.click();
  await page.locator('#unified-code').fill('123456');
  await expect(page.getByRole('alert').filter({ hasText: 'عليه حساب بالفعل' })).toBeVisible();
  expect(sends).toEqual([{ phone: '+201001234567', purpose: 'signup' }]);
  expect(accounts).toEqual([{ name: 'حلاق اختبار', phone: '+201001234567', password: 'fixture-pass', role: 'barber', code: '123456', accept: true }]);
  // back to the form as it was filled
  await page.getByRole('button', { name: 'غيّر الرقم أو ابدأ من الأول', exact: true }).click();
  await expect(page.locator('#unified-name')).toHaveValue('حلاق اختبار');
  // the password screen's «حساب جديد» tab opens the same form
  await page.getByRole('button', { name: 'الدخول بكلمة السر أو الإيميل', exact: true }).click();
  await page.getByRole('tab', { name: 'حساب جديد', exact: true }).click();
  await expect(page.locator('#unified-again')).toBeVisible();
});

test('barber entry stays unified even if OTP is disabled', async ({ page }) => {
  let sent = 0;
  await page.route('**/api/auth/unified-phone', route => route.fulfill({ json: { enabled: false } }));
  await page.route('**/api/otp/send', route => {
    if (route.request().method() === 'POST') sent++;
    return route.fulfill({ json: { otp: false } });
  });
  await page.goto('/login?as=barber&mode=signin');
  await expect(page.getByRole('button', { name: 'المتابعة برقم الموبايل', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'دخول سريع', exact: true })).toHaveAttribute('href', '/barbers');
  await page.getByRole('button', { name: 'المتابعة برقم الموبايل', exact: true }).click();
  await page.locator('#unified-phone').fill('01001234567');
  await page.getByRole('button', { name: 'متابعة', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'كود التحقق مش متاح دلوقتي' })).toBeVisible();
  expect(sent).toBe(0);
  await expect(page.getByRole('button', { name: 'الدخول بكلمة السر أو الإيميل', exact: true })).toBeVisible();
});


test('original brand, flat welcome and persistent theme on customer and barber login', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.route('**/api/otp/send', route => route.fulfill({ json: { otp: true, channel: 'beon' } }));
  await page.goto('/login?as=customer');
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('.unified-hero-logo')).toBeVisible();
  await expect(page.locator('.unified-hero-logo')).toHaveJSProperty('complete', true);
  expect(await page.locator('.unified-hero-logo').evaluate((img: HTMLImageElement) => img.naturalWidth > 0)).toBe(true);
  await expect(page.locator('.unified-hero')).toHaveCSS('background-image', 'none');
  await expect(page.locator('.unified-primary')).toHaveCSS('background-image', 'none');
  await expect(page.locator('.unified-hero-brand')).toHaveCSS('animation-name', 'none');
  await page.getByRole('button', { name: 'غامق', exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/login?as=barber');
  await expect(page.locator('.unified-hero-logo')).toBeVisible();
  await expect(page.getByRole('link', { name: 'دخول سريع', exact: true })).toHaveAttribute('href', '/barbers');
  await page.getByRole('button', { name: 'فاتح', exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'الدخول بكلمة السر أو الإيميل', exact: true }).click();
  await expect(page.locator('.login-legacy-card')).toBeVisible();
  await expect(page.locator('#lg-pass')).toBeVisible();
});
