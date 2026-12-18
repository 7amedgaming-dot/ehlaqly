import { expect, test } from '@playwright/test';

const quote = (egp: number) => ({ month: { egp, intro_pct: 0 }, year: { egp: egp * 10, intro_pct: 0 } });
// a test catalogue in the live shape (not production prices); the page must show it as is
type Plan = Record<string, unknown> & { key: string; signup_hidden?: boolean; month: { egp: number }; year: { egp: number } };
const plans: Plan[] = [
  { key: 'system', name: 'سيستم الاختبار', tier: 3, mode: 'system', public_listing: false, public_offer: false, monthly_tickets: null, max_staff: 20, max_chairs: 20, ...quote(150) },
  { key: 'start', name: 'أساسي الاختبار', tier: 3, mode: 'simple', monthly_tickets: 100, max_staff: 5, ...quote(450) },
  { key: 'pro', name: 'احترافي الاختبار', tier: 2, mode: 'system', monthly_tickets: 1000, max_staff: 15, max_chairs: 15, ...quote(1600) },
  { key: 'chain', name: 'مخفي الاختبار', tier: 1, mode: 'system', signup_hidden: true, monthly_tickets: 1000, max_staff: 50, max_chairs: 50, ...quote(3750) },
];
const ar = (n: number) => n.toLocaleString('ar-EG');

// LP3-04: the landing plans show exactly what plans_public returns (no price lives in src/),
// and one question (chairs) highlights the cheapest listed plan whose limits fit.
test('landing plans match plans_public and the chair question suggests a plan', async ({page}) => {
  await page.route('**/rest/v1/rpc/plans_public', route => route.fulfill({json:plans}));
  await page.goto('/');
  await page.locator('#prices').scrollIntoViewIfNeeded();
  const shown = plans.filter(p => !p.signup_hidden);
  await expect(page.locator('#prices .signature-plan')).toHaveCount(shown.length);
  for (const p of shown) await expect(page.locator(`#prices [data-plan="${p.key}"] .signature-price b`)).toHaveText(ar(p.month.egp));
  await page.locator('#prices .signature-switch button', {hasText:'سنوي'}).click();
  for (const p of shown) await expect(page.locator(`#prices [data-plan="${p.key}"] .signature-price b`)).toHaveText(ar(p.year.egp));

  const chairs = page.getByLabel('محلك فيه كام كرسي؟');
  const status = page.locator('#prices .signature-plan-pick [role=status]');
  await chairs.fill('4');
  await expect(page.locator('#prices .signature-plan.is-suggested')).toHaveAttribute('data-plan', 'start');
  await expect(status).toHaveText('الباقة المناسبة لمحلك: أساسي الاختبار');
  await chairs.fill('12');   // past the Basic staff limit; System and the hidden plan are never suggested
  await expect(page.locator('#prices .signature-plan.is-suggested')).toHaveAttribute('data-plan', 'pro');
  await chairs.fill('30');
  await expect(page.locator('#prices .signature-plan.is-suggested')).toHaveCount(0);
  await expect(status).toHaveText('كلّمنا ونظبطلك الباقة المناسبة.');
});
