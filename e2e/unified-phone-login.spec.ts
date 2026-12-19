import { expect, test } from '@playwright/test';

test('returning customer enters phone then password without sending an OTP', async ({ page }) => {
  const sends: unknown[] = [], signins: unknown[] = [];
  await page.route('**/api/otp/send', async route => {
    if (route.request().method() === 'POST') sends.push(route.request().postDataJSON());
    return route.fulfill({ json: { otp: true, channel: 'beon' } });
  });
  await page.route('**/api/signin', route => {
    signins.push(route.request().postDataJSON());
    return route.fulfill({ status: 400, json: { error: 'الرقم أو كلمة السر مش مظبوطين.' } });
  });
  await page.goto('/login?as=customer');
  await expect(page.getByRole('link', { name: 'دخول سريع', exact: true })).toHaveAttribute('href', '/explore');
  await page.getByRole('button', { name: 'المتابعة برقم الموبايل', exact: true }).click();
  await page.locator('#unified-phone').fill('01001234567');
  await page.getByRole('button', { name: 'متابعة', exact: true }).click();
  await expect(page.locator('#unified-pass')).toHaveAttribute('autocomplete', 'current-password');
  await expect(page.locator('#unified-code')).toHaveCount(0);
  await page.locator('#unified-pass').fill('fixture-pass');
  await page.getByRole('button', { name: 'ادخل', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'الرقم أو كلمة السر مش مظبوطين.' })).toBeVisible();
  expect(signins).toEqual([{ phone: '+201001234567', password: 'fixture-pass' }]);
  expect(sends).toEqual([]);
  // «أول مرة؟ اعمل حساب» opens the new account form with the number already in
  await page.getByRole('button', { name: 'أول مرة؟ اعمل حساب', exact: true }).click();
  await expect(page.locator('#unified-phone')).toHaveValue('01001234567');
  await expect(page.getByRole('group', { name: 'نوع الحساب' }).first()).toBeVisible();
  await page.locator('.unified-back').click();
  await page.getByRole('button', { name: 'المتابعة برقم الموبايل', exact: true }).click();
  await page.locator('#unified-phone').fill('01001234567');
  await page.getByRole('button', { name: 'متابعة', exact: true }).click();
  await page.getByRole('button', { name: 'نسيت كلمة السر؟', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'نسيت كلمة السر', exact: true })).toBeVisible();
  expect(sends).toEqual([]);
});

test('«سجّل محلك» asks for name, phone and password, then the code', async ({ page }) => {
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
  await page.getByRole('button', { name: 'سجّل محلك', exact: true }).click();
  const tops = [];
  for (const el of [page.locator('#unified-name'), page.locator('#unified-phone'), page.locator('#unified-pass')]) tops.push((await el.boundingBox())!.y);
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  const send = page.getByRole('button', { name: 'ابعتلي كود على الرقم', exact: true });
  await expect(page.getByRole('group', { name: 'نوع الحساب' })).toHaveCount(0);   // «سجّل محلك» is a barber account already
  await expect(page.locator('#unified-again')).toHaveCount(0);
  await expect(page.locator('#unified-terms')).toHaveCount(0);
  for (const [label, path] of [['الشروط', '/terms'], ['سياسة الخصوصية', '/privacy']]) {
    const link = page.getByRole('link', { name: label, exact: true });
    await expect(link).toHaveAttribute('href', path);
    await expect(link).toHaveAttribute('target', '_blank');
  }
  await page.locator('#unified-name').fill('حلاق اختبار');
  await page.locator('#unified-phone').fill('01001234567');
  await page.locator('#unified-pass').fill('short');
  await send.click();
  await expect(page.getByRole('alert').filter({ hasText: '8 حروف' })).toBeVisible();
  expect(sends).toEqual([]);   // no paid message before the form is right
  await page.locator('#unified-pass').fill('fixture-pass');
  await send.click();
  await page.locator('#unified-code').fill('123456');
  await expect(page.getByRole('alert').filter({ hasText: 'عليه حساب بالفعل' })).toBeVisible();
  expect(sends).toEqual([{ phone: '+201001234567', purpose: 'signup' }]);
  expect(accounts).toEqual([{ name: 'حلاق اختبار', phone: '+201001234567', password: 'fixture-pass', role: 'barber', code: '123456', accept: true }]);
  // back to the form as it was filled
  await page.getByRole('button', { name: 'غيّر الرقم أو ابدأ من الأول', exact: true }).click();
  await expect(page.locator('#unified-name')).toHaveValue('حلاق اختبار');
  // «مش حلاق؟» brings back the account type
  await page.getByRole('button', { name: 'مش حلاق؟ اعمل حساب زبون', exact: true }).click();
  await expect(page.getByRole('button', { name: /حساب عادي/ })).toHaveAttribute('aria-pressed', 'true');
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
  await expect(page.getByRole('link', { name: 'دخول سريع', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'المتابعة برقم الموبايل', exact: true }).click();
  await page.locator('#unified-phone').fill('01001234567');
  await page.getByRole('button', { name: 'متابعة', exact: true }).click();
  await expect(page.locator('#unified-pass')).toBeVisible();
  await expect(page.locator('#unified-code')).toHaveCount(0);
  expect(sent).toBe(0);
  await expect(page.getByRole('button', { name: 'الدخول بالإيميل', exact: true })).toBeVisible();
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
  await page.route('**/auth/v1/settings', route => route.fulfill({ json: { external: { google: true } } }));
  await page.goto('/login?as=barber');
  const welcome = page.locator('.unified-welcome');
  await expect(welcome.getByRole('button', { name: 'كمّل بحساب Google' })).toBeVisible();
  await expect(welcome.getByRole('button', { name: 'المتابعة برقم الموبايل' })).toBeVisible();
  await expect(welcome.getByRole('button')).toHaveCount(2);
  await expect(page.locator('.unified-hero-logo')).toBeVisible();
  await expect(page.getByRole('link', { name: 'دخول سريع', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'فاتح', exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.goto('/login');
  await page.getByRole('button', { name: 'الدخول بالإيميل', exact: true }).click();
  await expect(page.locator('.login-legacy-card')).toBeVisible();
  await expect(page.locator('#lg-pass')).toBeVisible();
});
