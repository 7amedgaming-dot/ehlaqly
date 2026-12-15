import { expect, test } from '@playwright/test';

test('barber hero and SEO have no starting price and internal plans are separate', async ({ page }) => {
  await page.goto('/barbers');
  const hero = page.locator('.lp-hero');
  await expect(hero).toBeVisible();
  await expect(hero).not.toContainText(/جنيه|١٥٠|150/);
  await expect(page.locator('meta[name="description"]')).not.toHaveAttribute('content', /جنيه|١٥٠|150/);
  const booking = page.getByRole('region', { name: 'باقات الظهور والحجز' });
  const internal = page.getByRole('region', { name: 'باقة الإدارة الداخلية' });
  await expect(booking.locator('.plan')).toHaveCount(1);
  await expect(booking).toContainText('أساسي الاختبار');
  await expect(booking).toContainText('١٠٠ فرد');
  await expect(internal.locator('.plan')).toHaveCount(1);
  await expect(internal).toContainText('سيستم الاختبار');
  await expect(internal).toContainText('مش بيظهر للزباين ولا بياخد حجوزات أونلاين');
  await expect(internal).not.toContainText('أول شهر ببلاش');
  await expect(page.getByText('مخفي الاختبار')).toHaveCount(0);
  await expect(page.getByText('كل الباقات:', { exact: false })).toHaveCount(0);
});
