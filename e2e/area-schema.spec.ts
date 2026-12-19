import { expect, test } from '@playwright/test';

// LP3-06: area pages tell search engines where they sit (احلقلي › حلاق في <المنطقة>), and never claim ratings
test('area page carries a breadcrumb and its shop list in JSON-LD', async ({page}) => {
  await page.goto('/area/maadi');
  await expect(page.getByRole('heading',{level:1,name:'حلاق في المعادي'})).toBeVisible();
  const ld=JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())||'{}');
  const types=(ld['@graph'] as {'@type':string}[]).map(x=>x['@type']);
  expect(types).toEqual(['ItemList','BreadcrumbList']);
  const crumbs=(ld['@graph'][1] as {itemListElement:{name:string;item:string}[]}).itemListElement;
  expect(crumbs.map(c=>c.name)).toEqual(['احلقلي','حلاق في المعادي']);
  expect(crumbs[1].item).toMatch(/\/area\/maadi$/);
  expect(JSON.stringify(ld)).not.toContain('aggregateRating');
});

// LP3-06: the SEO pages share the landing header and footer, and keep their own links
for (const path of ['/barbers', '/area/maadi']) {
  test(`${path} uses the landing header and footer`, async ({page}) => {
    await page.goto(path);
    await expect(page.locator('.signature-header .signature-nav-cta')).toBeVisible();
    const footer=page.locator('.signature-footer');
    await expect(footer.getByRole('link',{name:'سياسة الخصوصية'})).toHaveAttribute('href','/privacy');
    await expect(footer.getByRole('link',{name:'الأسئلة الشائعة'})).toHaveAttribute('href','/#help');
  });
}
