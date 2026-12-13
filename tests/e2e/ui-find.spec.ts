import { test, expect } from '@playwright/test';
import { UI_MONTH } from './ui-month';

// Find on the Budget page, against the month seeded by ui.setup.ts.

test('a search with no hits says so instead of showing empty tables', async ({ page }) => {
  await page.goto(`/month/${UI_MONTH}`);
  const bills = page.getByRole('heading', { name: 'Bills', exact: true, level: 2 });
  const noMatches = page.getByRole('heading', { name: 'No matches', exact: true });
  await expect(bills).toBeVisible();

  await page.getByRole('button', { name: 'Find bills and income' }).click();
  await page.getByRole('textbox', { name: 'Find', exact: true }).fill('no such bill zzz');

  await expect(noMatches).toBeVisible();
  await expect(bills).toBeHidden();

  // Esc clears the search and brings the list back.
  await page.keyboard.press('Escape');
  await expect(bills).toBeVisible();
  await expect(noMatches).toBeHidden();
});
