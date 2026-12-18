import { expect, test } from '@playwright/test';

type Plan = { key: string; signup_hidden?: boolean; month: { egp: number }; year: { egp: number } };
const ar = (n: number) => n.toLocaleString('ar-EG');

// LP3-04: the landing plans show exactly what plans_public returns (no price lives in src/),
// and one question (chairs) highlights the cheapest listed plan whose limits fit.
test('landing plans match plans_public and the chair question suggests a plan', async ({page}) => {
  const res = page.waitForResponse(r => r.url().endsWith('/rpc/plans_public'));
  await page.goto('/');
  await page.locator('#prices').scrollIntoViewIfNeeded();
  const plans = (await (await res).json() as Plan[]).filter(p => !p.signup_hidden);
  const cards = page.locator('#prices .signature-plan');
  await expect(cards).toHaveCount(plans.length);
  for (const p of plans) await expect(page.locator(`#prices [data-plan="${p.key}"] .signature-price b`)).toHaveText(ar(p.month.egp));
  await page.locator('#prices .signature-switch button', {hasText:'سنوي'}).click();
  for (const p of plans) await expect(page.locator(`#prices [data-plan="${p.key}"] .signature-price b`)).toHaveText(ar(p.year.egp));

  // fixture: «أساسي الاختبار» (start) allows 2 staff; System is never suggested
  const chairs = page.getByLabel('محلك فيه كام كرسي؟');
  await chairs.fill('2');
  await expect(page.locator('#prices .signature-plan.is-suggested')).toHaveAttribute('data-plan', 'start');
  await expect(page.locator('#prices .signature-plan-pick [role=status]')).toHaveText('الباقة المناسبة لمحلك: أساسي الاختبار');
  await chairs.fill('9');
  await expect(page.locator('#prices .signature-plan.is-suggested')).toHaveCount(0);
  await expect(page.locator('#prices .signature-plan-pick [role=status]')).toHaveText('كلّمنا ونظبطلك الباقة المناسبة.');
});
