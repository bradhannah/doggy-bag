import { test, expect, type Page } from '@playwright/test';

// Budget rows: recording a payment updates the list where it stands, the record
// button lives in the Paid column, and each job has one way in.
//
// The spec records payments, so it has its own month and leaves the layout checks'
// month alone. The month is older than the insurance flow's, because a claim's
// unpaid reimbursement is shown in the newest month that exists. Its tests share
// that month, so they run in order.
const MONTH = '2030-04';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  const response = await request.post(`/api/months/${MONTH}/generate`, { data: {} });
  expect([201, 409]).toContain(response.status());
});

async function openBudget(page: Page) {
  await page.goto(`/month/${MONTH}`);
  await expect(page.getByRole('heading', { name: 'Bills', exact: true, level: 2 })).toBeVisible();
}

async function itemNames(page: Page) {
  const names = await page.locator('.occurrence-card .name-link').allTextContents();
  return names.map((name) => name.trim());
}

function card(page: Page, name: string) {
  return page.locator('.occurrence-card').filter({ hasText: name });
}

async function pay(page: Page, name: string) {
  await page.getByRole('button', { name: `Pay ${name}`, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Record payment' });
  await dialog.getByRole('button', { name: /^Record payment \$/ }).click();
  await expect(dialog).toBeHidden();
  await expect(card(page, name).getByText('Paid', { exact: true })).toBeVisible();
}

test('recording a payment updates the list in place and leaves Find alone', async ({ page }) => {
  await openBudget(page);
  await page.getByRole('button', { name: 'Find bills and income' }).click();
  const find = page.getByRole('textbox', { name: 'Find', exact: true });
  await find.fill('UI');
  await find.press('Enter');
  await expect(find).not.toBeFocused();

  // Mark the list, and watch for it leaving the page: a rebuilt list is a new element.
  await page.evaluate(() => {
    const state = window as unknown as { listGone: boolean };
    state.listGone = false;
    (document.querySelector('.detailed-layout') as HTMLElement).dataset.kept = 'yes';
    new MutationObserver(() => {
      if (!document.querySelector('.detailed-layout')) state.listGone = true;
    }).observe(document.body, { childList: true, subtree: true });
  });

  await pay(page, 'UI Electric');

  expect(
    await page.evaluate(() => ({
      kept: (document.querySelector('.detailed-layout') as HTMLElement | null)?.dataset.kept,
      listGone: (window as unknown as { listGone: boolean }).listGone,
    }))
  ).toEqual({ kept: 'yes', listGone: false });
  await expect(find).toHaveValue('UI');
  await expect(find).not.toBeFocused();

  // The toast sits at the bottom centre and lets clicks through, except on Undo.
  const toast = page.getByRole('alert').filter({ hasText: 'Payment recorded' });
  await expect(toast).toBeVisible();
  const box = (await toast.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(2);
  expect(box.y).toBeGreaterThan(viewport.height / 2);
  expect(await toast.evaluate((element) => getComputedStyle(element).pointerEvents)).toBe('none');

  await toast.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pay UI Electric', exact: true })).toBeVisible();
  await expect(toast).toBeHidden();

  // Without the toast, Reopen is in the row's menu.
  await pay(page, 'UI Electric');
  await page.getByRole('button', { name: 'More options for UI Electric', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Reopen payment' }).click();
  await expect(page.getByRole('button', { name: 'Pay UI Electric', exact: true })).toBeVisible();
});

test('a row just paid keeps its place, even with Hide completed on', async ({ page }) => {
  await openBudget(page);
  await page.getByRole('button', { name: 'Hide completed items' }).click();
  const before = await itemNames(page);
  expect(before).toContain('UI Internet');

  await pay(page, 'UI Internet');
  expect(await itemNames(page)).toEqual(before);

  // Saving the next payment is when the earlier row tucks away.
  await pay(page, 'UI Electric');
  await expect(card(page, 'UI Internet')).toHaveCount(0);
  await expect(card(page, 'UI Electric')).toHaveCount(1);

  // Turning Hide completed off and on again lays the list out afresh: nothing is kept.
  const hideCompleted = page.getByRole('button', { name: 'Hide completed items' });
  await hideCompleted.click();
  await expect(card(page, 'UI Internet')).toHaveCount(1);
  await expect(card(page, 'UI Electric')).toHaveCount(1);
  await hideCompleted.click();
  await expect(card(page, 'UI Electric')).toHaveCount(0);
  await expect(card(page, 'UI Internet')).toHaveCount(0);
});

test('the record button fits in the Paid column', async ({ page }) => {
  await openBudget(page);
  const cells = page.locator('.occurrence-row [data-col="paid"]');
  expect(await cells.count()).toBeGreaterThan(2);
  expect(await page.getByRole('button', { name: /^(Pay|Receive) / }).count()).toBeGreaterThan(1);

  for (const cell of await cells.all()) {
    const cellBox = (await cell.boundingBox())!;
    const button = cell.getByRole('button');
    if ((await button.count()) === 0) continue;
    const buttonBox = (await button.boundingBox())!;
    expect(buttonBox.x).toBeGreaterThanOrEqual(cellBox.x - 0.5);
    expect(Math.abs(buttonBox.x + buttonBox.width - (cellBox.x + cellBox.width))).toBeLessThan(1);
  }
});

test('one Add bill button, and payments are added from the item menu', async ({ page }) => {
  await openBudget(page);
  await expect(page.getByRole('button', { name: 'Add bill', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Add ad-hoc/ })).toHaveCount(0);

  const rent = card(page, 'UI Rent');
  await expect(rent.locator('.occurrence-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'UI Rent options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Add a payment' }).click();
  await expect(rent.locator('.occurrence-row')).toHaveCount(2);

  await page.getByRole('button', { name: 'UI Rent options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'View details' }).click();
  await expect(page.getByRole('dialog')).toContainText('UI Rent');
});

// A row scrolled into view and clicked straight away used to open its menu and shut
// it again: the page reports the end of a scroll a moment after the click, and any
// report of a scroll closed the menu. It took a second click to get it.
test('a row menu opens on the first click after a scroll, and closes when the page scrolls on', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await openBudget(page);

  const result = await page.evaluate(async () => {
    const buttons = document.querySelectorAll<HTMLButtonElement>(
      'button[aria-label^="More options for"]'
    );
    const button = buttons[buttons.length - 1];
    const before = button.getBoundingClientRect().top;
    button.scrollIntoView({ block: 'center' });
    button.click();
    // Long enough for the scroll's own report, which comes after the click
    await new Promise((resolve) => setTimeout(resolve, 300));
    return {
      scrolled: Math.abs(button.getBoundingClientRect().top - before) > 1,
      open: document.querySelector('[role="menu"]') !== null,
    };
  });
  expect(result).toEqual({ scrolled: true, open: true });

  // The menu doesn't follow the page, so scrolling on still closes it.
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await page.mouse.move(640, 240);
  await page.mouse.wheel(0, -150);
  await expect(menu).toHaveCount(0);
});
