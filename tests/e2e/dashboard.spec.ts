import { test, expect } from '@playwright/test';

// The Dashboard's Late and Next 7 days lists depend on today's date, so each test sets
// the browser's clock inside a month this spec keeps to itself. Specs share one server:
// the month is not one another spec uses, and it is older than the insurance flow's,
// because a claim's unpaid reimbursement is shown in the newest month that exists.
// Its bill and income are one-off entries, so no other spec's month picks them up.
const MONTH = '2028-05';

// The second test relies on the first one having put its payment back.
test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  expect((await request.post(`/api/months/${MONTH}/generate`, { data: {} })).status()).toBe(201);
  // A one-off entry added to another month is dated that month's first day
  const bill = await request.post(`/api/months/${MONTH}/adhoc/bills`, {
    data: { name: 'Dash Hydro', amount: 11240 },
  });
  expect(bill.status()).toBe(201);
  const income = await request.post(`/api/months/${MONTH}/adhoc/incomes`, {
    data: { name: 'Dash Bonus', amount: 350000 },
  });
  expect(income.status()).toBe(201);
});

test('a late bill is paid from the dashboard, and Undo puts it back', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2028, 4, 12, 10, 0));
  await page.goto('/');
  await expect(page.getByText('Friday, May 12 · 19 days left')).toBeVisible();

  const late = page.getByRole('region', { name: 'Late' });
  const hydro = late.getByRole('listitem').filter({ hasText: 'Dash Hydro' });
  await expect(hydro).toContainText('due May 1 · 11 days late');
  await expect(hydro).toContainText('$112.40');
  await expect(late.getByRole('listitem').filter({ hasText: 'Dash Bonus' })).toContainText(
    'expected May 1 · 11 days late'
  );
  await expect(page.getByRole('img', { name: 'Expenses: $112.40 late' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Income: $3,500.00 late' })).toBeVisible();
  // Nothing else is due in the week after the 12th
  await expect(page.getByRole('region', { name: 'Next 7 days' })).toContainText(
    'Nothing is due in the next 7 days.'
  );

  await hydro.getByRole('button', { name: 'Pay Dash Hydro' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Dash Hydro');
  await dialog.getByRole('button', { name: 'Record payment $112.40' }).click();

  await expect(hydro).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Expenses: $112.40 paid' })).toBeVisible();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(hydro).toBeVisible();
  await expect(page.getByRole('img', { name: 'Expenses: $112.40 late' })).toBeVisible();
});

test('what is due today is listed under Next 7 days, not as late', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2028, 4, 1, 10, 0));
  await page.goto('/');
  await expect(page.getByText('Monday, May 1 · 30 days left')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Late' })).toContainText('Nothing is late.');

  const upcoming = page.getByRole('region', { name: 'Next 7 days' });
  await expect(upcoming.getByRole('listitem').filter({ hasText: 'Dash Hydro' })).toContainText(
    /Today\s*Dash Hydro\s*\$112\.40/
  );
  await expect(upcoming.getByRole('listitem').filter({ hasText: 'Dash Bonus' })).toContainText(
    /Today\s*Dash Bonus\s*Income\s*\+\$3,500\.00/
  );
  await expect(upcoming).toContainText('$112.40 out');
  await expect(upcoming).toContainText('$3,500.00 in');
  await expect(page.getByRole('img', { name: 'Expenses: $112.40 still to pay' })).toBeVisible();

  await page.getByRole('link', { name: 'Open Budget' }).click();
  await expect(page).toHaveURL(new RegExp(`/month/${MONTH}$`));
});
