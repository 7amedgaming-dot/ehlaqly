import { expect, test } from '@playwright/test';

// LP3-06: the hero quick search goes to /explore with the text, and the explore search starts with it
test('hero search opens explore with the search filled', async ({page}) => {
  await page.goto('/');
  const box=page.getByRole('search').getByRole('searchbox');
  await box.fill('المعادي');
  await box.press('Enter');
  await expect(page).toHaveURL(/\/explore\?q=%D8%A7%D9%84%D9%85%D8%B9%D8%A7%D8%AF%D9%8A$/);
  await expect(page.locator('.compact-search input')).toHaveValue('المعادي');
});
