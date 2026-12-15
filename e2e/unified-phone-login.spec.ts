import { expect, test } from '@playwright/test';

test('unified customer entry asks only for phone, OTP, then name, account type and terms; quick entry is a guest link', async ({ page }) => {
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
  await page.locator('#unified-name').fill('عميل اختبار');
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
  await expect(page.locator('.unified-login').getByRole('alert')).toContainText('كود التحقق مش متاح دلوقتي');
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
