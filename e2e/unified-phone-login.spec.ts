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

test('barber entry stays unified even if OTP is disabled', async ({ page }) => {
  let sent = 0;
  await page.route('**/api/auth/unified-phone', route => route.fulfill({ json: { enabled: false } }));
  await page.route('**/api/otp/send', route => {
    if (route.request().method() === 'POST') sent++;
    return route.fulfill({ json: { otp: false } });
  });
  await page.goto('/login?as=barber&mode=signin');
  await expect(page.getByRole('button', { name: 'المتابعة برقم الموبايل', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'دخول سريع', exact: true })).toHaveAttribute('href', '/explore');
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
  await page.goto('/login?as=barber');
  await expect(page.getByRole('button', { name: 'سجّل محلك', exact: true })).toHaveCount(0);
  await expect(page.locator('.unified-hero-logo')).toBeVisible();
  await expect(page.getByRole('link', { name: 'دخول سريع', exact: true })).toHaveAttribute('href', '/explore');
  await page.getByRole('button', { name: 'فاتح', exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'الدخول بالإيميل', exact: true }).click();
  await expect(page.locator('.login-legacy-card')).toBeVisible();
  await expect(page.locator('#lg-pass')).toBeVisible();
});
