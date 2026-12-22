import { expect, test } from '@playwright/test';

test.describe('server first paint without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  for (const [path, title] of [
    ['/', 'حلاقتك أسهل.. وشغلك أذكى.'],
    ['/login', 'أهلًا بيك!'],
    ['/about', 'عن احلقلي'],
    ['/barbers', 'محلك منظّم، والزباين جاية على دورها.'],
    ['/terms', 'شروط الاستخدام والاشتراك'],
    ['/privacy', 'سياسة الخصوصية'],
  ]) {
    test(`public HTML for ${path} is not a boot placeholder`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: title, exact: true })).toHaveCount(1);
      await expect(page.locator('.boot')).toHaveCount(0);
    });
  }

  for (const path of ['/barber', '/account', '/admin']) {
    test(`private HTML for ${path} retains the boot gate`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('.boot')).toHaveCount(1);
    });
  }
});
