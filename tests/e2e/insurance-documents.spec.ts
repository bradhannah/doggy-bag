import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

// A claim's documents are read beside the claim, inside the app, and copies of them
// are saved to Downloads by the backend.

// The smallest files the upload accepts: one blank page, and one pixel
const PDF = [
  '%PDF-1.4',
  '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
  '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj',
  '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj',
  'trailer<</Root 1 0 R>>',
  '%%EOF',
].join('\n');
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function post<T>(request: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await request.post(path, { data });
  expect(response.status(), `${path}: ${await response.text()}`).toBeLessThan(300);
  return (await response.json()) as T;
}

// Uploaded from the page, the way the app does it
async function attach(
  page: Page,
  claimId: string,
  file: { name: string; type: string; text?: string; base64?: string },
  fields: Record<string, string>
): Promise<{ id: string }> {
  const result = await page.evaluate(
    async ({ claimId, file, fields }) => {
      const bytes = file.base64
        ? Uint8Array.from(atob(file.base64), (character) => character.charCodeAt(0))
        : new TextEncoder().encode(file.text ?? '');
      const form = new FormData();
      form.append('file', new File([bytes], file.name, { type: file.type }));
      for (const [key, value] of Object.entries(fields)) form.append(key, value);
      const response = await fetch(`/api/insurance-claims/${claimId}/documents`, {
        method: 'POST',
        body: form,
      });
      return { status: response.status, body: await response.text() };
    },
    { claimId, file, fields }
  );
  expect(result.status, result.body).toBe(201);
  return JSON.parse(result.body) as { id: string };
}

async function seedClaim(page: Page, request: APIRequestContext) {
  // These tests run side by side, so the time alone is not a unique name
  const stamp = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const category = await post<{ id: string }>(request, '/api/insurance-categories', {
    name: `E2E Physio ${stamp}`,
    icon: '🏃',
    sort_order: 60,
    is_active: true,
  });
  const plan = await post<{ id: string }>(request, '/api/insurance-plans', {
    name: `Docs Plan ${stamp}`,
    is_active: true,
  });
  const member = await post<{ id: string }>(request, '/api/family-members', {
    name: `Docs Person ${stamp}`,
    plans: [plan.id],
  });
  // Far from any month the Budget flows use
  const claim = await post<{ id: string }>(request, '/api/insurance-claims', {
    family_member_id: member.id,
    category_id: category.id,
    service_date: '2031-07-03',
    total_amount: 9000,
  });

  await page.goto('/insurance');
  const receipt = await attach(
    page,
    claim.id,
    { name: `clinic-receipt-${stamp}.pdf`, type: 'application/pdf', text: PDF },
    { document_type: 'receipt' }
  );
  const scan = await attach(
    page,
    claim.id,
    { name: `eob-scan-${stamp}.png`, type: 'image/png', base64: PNG },
    { document_type: 'eob', related_plan_id: plan.id }
  );
  return {
    claim,
    receipt: { ...receipt, name: `clinic-receipt-${stamp}.pdf` },
    scan: { ...scan, name: `eob-scan-${stamp}.png` },
    planName: `Docs Plan ${stamp}`,
  };
}

test('a document opens beside its claim, and Back returns to the claims', async ({
  page,
  request,
}) => {
  const { claim, receipt, scan, planName } = await seedClaim(page, request);
  // Wide enough for a readable page beside the claim
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto(`/insurance?claim=${claim.id}`);
  const documents = page.getByRole('region', { name: 'Documents' });
  await expect(documents.getByRole('heading')).toHaveText('Documents · 2');
  await expect(documents.getByRole('listitem').filter({ hasText: receipt.name })).toContainText(
    /Receipt · PDF · \d+ B · added /
  );
  const claimsHeading = page.getByRole('heading', { name: 'Claims', exact: true });
  const summary = page.locator('.summary-cards');
  await expect(claimsHeading).toBeVisible();
  await expect(summary).toBeVisible();

  // The document takes the list's place; the claim stays beside it
  await documents.getByRole('button', { name: `View ${receipt.name}` }).click();
  const viewer = page.getByRole('region', { name: 'Document viewer' });
  await expect(viewer).toBeVisible();
  await expect(viewer.locator('iframe')).toHaveAttribute(
    'src',
    new RegExp(`/api/insurance-claims/${claim.id}/documents/${receipt.id}#`)
  );
  await expect(claimsHeading).toBeHidden();
  await expect(summary).toBeHidden();
  await expect(page.getByRole('region', { name: 'Next step' })).toBeVisible();
  await expect(documents.getByRole('listitem').filter({ hasText: receipt.name })).toContainText(
    'Open on the left'
  );

  // Its other documents are a tab away
  await expect(viewer.getByRole('tab')).toHaveText(['Receipt', `EOB · ${planName}`]);
  await viewer.getByRole('tab', { name: `EOB · ${planName}` }).click();
  const image = viewer.getByRole('img', { name: scan.name });
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);

  // Zoom is a wider page
  const fitted = (await image.boundingBox())!.width;
  await viewer.getByRole('button', { name: 'Zoom in' }).click();
  await expect(viewer.getByRole('button', { name: /^Zoom 125%/ })).toBeVisible();
  expect((await image.boundingBox())!.width).toBeCloseTo(fitted * 1.25, 0);

  // Back, and the claims are where they were
  await viewer.getByRole('button', { name: 'Back' }).click();
  await expect(viewer).toHaveCount(0);
  await expect(claimsHeading).toBeVisible();
  await expect(summary).toBeVisible();

  // Escape does the same
  await documents.getByRole('button', { name: `View ${scan.name}` }).click();
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
});

test('in a narrow window the document takes the page', async ({ page, request }) => {
  const { claim, receipt } = await seedClaim(page, request);
  await page.setViewportSize({ width: 800, height: 600 });

  await page.goto(`/insurance?claim=${claim.id}`);
  const documents = page.getByRole('region', { name: 'Documents' });
  await documents.getByRole('button', { name: `View ${receipt.name}` }).click();

  const viewer = page.getByRole('region', { name: 'Document viewer' });
  await expect(viewer).toBeVisible();
  await expect(documents).toBeHidden();

  await viewer.getByRole('button', { name: 'Back' }).click();
  await expect(documents).toBeVisible();
});

test('downloading saves a copy and never replaces one', async ({ page, request }) => {
  const { claim, receipt, scan } = await seedClaim(page, request);

  await page.goto(`/insurance?claim=${claim.id}`);
  const documents = page.getByRole('region', { name: 'Documents' });
  const receiptRow = documents.getByRole('listitem').filter({ hasText: receipt.name });
  const scanRow = documents.getByRole('listitem').filter({ hasText: scan.name });

  await documents.getByRole('button', { name: `Download ${receipt.name}` }).click();
  await expect(page.getByText('Saved to Downloads', { exact: true }).last()).toBeVisible();
  await expect(receiptRow).toContainText('Saved to Downloads');
  await expect(scanRow).not.toContainText('Saved to Downloads');

  await documents.getByRole('button', { name: 'Download all' }).click();
  await expect(page.getByText('2 documents saved to Downloads')).toBeVisible();
  await expect(scanRow).toContainText('Saved to Downloads');

  // Two copies of the receipt are on disk by now, so a third is given the next free name
  const third = await post<{ path: string; filename: string }>(
    request,
    `/api/insurance-claims/${claim.id}/documents/${receipt.id}/save`,
    {}
  );
  expect(third.filename).toBe(receipt.name.replace('.pdf', ' (2).pdf'));
  // The tests' backend saves into its throwaway folder, not the real Downloads
  expect(third.path).toMatch(/doggybag-e2e-[^/]+\/downloads\//);
});
