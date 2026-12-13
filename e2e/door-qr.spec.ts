import { expect, test } from '@playwright/test';
import QRCode from 'qrcode';
import { ID, openFixture, useFixture } from './fixtures';

test('door QR preview and print use the original shop link and a single A4 page, not a receipt', async ({ context, page }) => {
  await context.addInitScript(({ id }) => {
    localStorage.setItem(`ehlaqly:desk-tab:${id}`, 'shop');
    sessionStorage.setItem('ehlaqly:shop-section', 'qr');
    localStorage.setItem('ehlaqly:prefs', JSON.stringify({ theme: 'dark', lang: 'ar', text: 'xl' }));
  }, { id: ID });
  await page.setViewportSize({ width: 375, height: 812 });
  const shopName = 'صالون الاختبار للحلاقة والعناية بالشعر والذقن';
  await useFixture(context, 'barber', (name, route) => {
    const replies: Record<string, unknown> = {
      my_shops: [{ id: ID, slug: 'fixture', name: shopName, is_verified: true, is_open: true, owner: true, state: 'active',
        plan: 'pro', tier: 2, mode: 'system', plan_name: 'pro', used: 1, limit: 100 }],
      shop_entitlements: { features: ['queue', 'requests', 'pos'] },
      shop_my_access: { role: 'owner', perms: ['queue', 'pos'] },
      shop_desk_info: { name: shopName, area: 'السويس', hours: '', offer: null, services: [], photos: [], barbers: [] },
      shop_setup_get: null, shop_approval_info: null, shop_home_status: null,
      // The shop tab also mounts ReferralCard; its real response shape is an object, not the fixture fallback array.
      shop_referrals: { code: 'FIXTURE', rewards_on: false, joined: 0, qualified: 0, counted: 0, toward: 0, months: 0, used: 0, available: 0, next_pct: 0, rewards: [] },
      shop_state: { chairs: [], queue: [] }, shop_requests: [], shop_accepted: [],
    };
    return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
  });
  await openFixture(page, '/barber');
  const preview = page.locator('.door-qr-preview');
  await expect(preview).toBeVisible();
  await expect(preview.locator('.door-qr-branded .door-qr-art')).toBeVisible();
  await expect(preview.locator('.door-qr-art')).toHaveAttribute('aria-hidden', 'true');
  await expect(preview.locator('.door-qr-name')).toHaveText(shopName);
  const mark = preview.locator('.door-qr-brand img');
  await expect(mark).toBeVisible();
  await expect(mark).toHaveAttribute('src', '/icon.svg');
  await expect.poll(() => mark.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  const poster = preview.locator('..');
  const print = poster.getByRole('button', { name: /اطبع \/ احفظ PDF/ });
  await expect(print).toBeEnabled();
  await expect(page.locator('#print-door-qr')).toBeHidden();
  const share = await poster.getByRole('link', { name: 'شارك اللينك' }).getAttribute('href');
  const link = new URL(share!).searchParams.get('text')!.split(' ').at(-1)!;
  expect(link).toMatch(/\/s\/fixture\?r=1$/);
  const expected = await QRCode.toString(link, { type: 'svg', margin: 4, width: 600, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#FFFFFF' } });
  const actual = await preview.locator('.door-qr-code svg').getAttribute('viewBox');
  expect(expected).toContain(`viewBox="${actual}"`);
  const actualPath = await preview.locator('.door-qr-code svg path').last().getAttribute('d');
  expect(expected).toContain(`d="${actualPath}"`);
  expect(await preview.evaluate(el => el.getBoundingClientRect().right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1)).toBe(true);

  // Simulate print dialog while exercising the actual handler, then produce the browser PDF.
  await page.evaluate(() => { window.print = () => undefined; });
  await print.click();
  await expect(page.locator('body')).toHaveAttribute('data-print-door-qr', 'true');
  await page.emulateMedia({ media: 'print' });
  const sheet = page.locator('#print-door-qr');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.door-qr-branded .door-qr-art')).toBeVisible();
  const artBehindCode = await sheet.locator('.door-qr-art').evaluate(el => getComputedStyle(el).zIndex === '-1' && getComputedStyle(el).pointerEvents === 'none');
  expect(artBehindCode).toBe(true);
  await expect(sheet.locator('.door-qr-brand img')).toBeVisible();
  expect(await sheet.locator('.door-qr-brand img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(preview).toBeHidden();
  const fit = await sheet.evaluate(el => ({
    width: el.getBoundingClientRect().width,
    height: el.getBoundingClientRect().height,
    frame: el.querySelector('.door-qr-frame')!.getBoundingClientRect().bottom,
    footer: el.querySelector('.door-qr-link')!.getBoundingClientRect().bottom,
    scroll: el.scrollHeight, client: el.clientHeight,
  }));
  expect(fit.width).toBeCloseTo(210 * 96 / 25.4, 0);
  expect(fit.height).toBeCloseTo(296 * 96 / 25.4, 0);
  expect(fit.footer).toBeLessThanOrEqual(fit.frame);
  expect(fit.scroll).toBeLessThanOrEqual(fit.client + 1);
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false })).toString('latin1');
  expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
  const box = pdf.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
  expect(Number(box?.[1])).toBeCloseTo(210 * 72 / 25.4, 0);
  expect(Number(box?.[2])).toBeCloseTo(297 * 72 / 25.4, 0);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({ media: 'screen' });
  await expect(page.locator('body')).not.toHaveAttribute('data-print-door-qr', 'true');
  await expect(preview).toBeVisible();
});
