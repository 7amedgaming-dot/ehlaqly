import { expect, test } from '@playwright/test';

test('desktop hero shows APK information and desktop shortcut, with a real download QR', async ({page}) => {
  await page.goto('/');
  // LP3-02: the first hero screen is loaded up front (no empty grey box) and the name is «احلقلي»
  await expect(page).toHaveTitle(/^احلقلي/);
  const first=page.locator('img.eh-real-screen-bookings');
  await expect(first).not.toHaveAttribute('loading','lazy');
  await expect.poll(()=>first.evaluate((i: HTMLImageElement)=>i.complete&&i.naturalWidth>0)).toBe(true);
  await page.locator('.signature-install-more > summary').click();   // LP3-02: one hero button opens the options
  const controls=page.getByTestId('hero-install-actions');
  await expect(controls.getByRole('link',{name:/حمّل احلقلي APK/})).toHaveAttribute('href','/app');
  await controls.getByRole('button',{name:'تثبيت على الكمبيوتر',exact:true}).click();
  await expect(controls.getByRole('list')).toBeVisible();
  const qr=page.getByTestId('apk-download-qr');
  await qr.scrollIntoViewIfNeeded();
  await expect(qr.getByRole('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  await expect(qr.getByRole('link')).toHaveAttribute('href','/app');
  const canonical=await page.locator('link[rel="canonical"]').getAttribute('href');
  expect(canonical).toBeTruthy();
  expect(new URL(canonical!).origin).toBe('https://ehlaqly.com');
  expect(new URL(canonical!).pathname).toBe('/');
  const schema=JSON.parse((await page.locator('#ehlaqly-website-schema').textContent())||'{}');
  expect(schema['@graph'].map((entry: {'@type':string})=>entry['@type'])).toEqual(['Organization','WebSite','FAQPage']);
  // LP3-06: the FAQ schema carries the questions the page shows
  const faqLd=schema['@graph'][2] as {mainEntity:{name:string}[]};
  for (const q of faqLd.mainEntity) await expect(page.locator('.signature-faq summary',{hasText:q.name})).toHaveCount(1);
  expect(JSON.stringify(schema)).not.toContain('aggregateRating');
});

for(const [device,userAgent,apk] of [
  ['Android','Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',true],
  ['iPhone','Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',false],
] as const) {
  test(device+' has the appropriate top install actions', async ({browser}) => {
    const context=await browser.newContext({userAgent,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    try {
      const page=await context.newPage();
      await page.goto('/');
      await page.locator('.signature-install-more > summary').click();   // LP3-02: one hero button opens the options
      const controls=page.getByTestId('hero-install-actions');
      await expect(controls.getByRole('button',{name:'إضافة للشاشة الرئيسية',exact:true})).toBeVisible();
      await expect(controls.getByRole('link',{name:/APK/})).toHaveCount(apk?1:0);
      await controls.getByRole('button',{name:'إضافة للشاشة الرئيسية',exact:true}).click();
      await expect(controls.getByRole('list')).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    } finally {await context.close();}
  });
}
