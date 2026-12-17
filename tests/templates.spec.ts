import { test, expect, type APIRequestContext } from '@playwright/test';

const password = 'LocalPreview26!';
async function token(request: APIRequestContext, account: string) {
  const response = await request.post('http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator',
    { data: { email: account + '@example.test', password, returnSecureToken: true } });
  return { Authorization: 'Bearer ' + (await response.json()).idToken };
}

test('administrators publish new wording, it appears on issued letters, and it can be rolled back', async ({ page, request }) => {
  const admin = await token(request, 'admin');
  const hr = await token(request, 'hr');
  const field = await token(request, 'field');
  expect((await request.get('/api/templates', { headers: hr })).status()).toBe(403);
  expect((await request.post('/api/templates/offer/draft', { headers: hr, data: { overrides: {} } })).status()).toBe(403);
  expect((await request.get('/api/templates/published', { headers: field })).status()).toBe(403);
  // Bad edits are refused by the server, not just the screen.
  const unknown = await request.post('/api/templates/offer/draft', { headers: admin, data: { overrides: { 'offer.exit': ['Hello {{salary}}'] } } });
  expect(unknown.status()).toBe(400);
  const dropped = await request.post('/api/templates/offer/draft', { headers: admin, data: { overrides: { 'offer.compensation': ['No pay paragraph here.'] } } });
  expect(dropped.status()).toBe(400);
  expect((await request.post('/api/templates/offer/draft', { headers: admin, data: { overrides: { 'agreement.extra': ['x'] } } })).status()).toBe(400);

  await page.goto('/#templates');
  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Document wording' }).first()).toBeVisible();
  const before = (await (await request.get('/api/templates/published', { headers: admin })).json()).versions.offer as number;

  const marker = 'Test wording ' + Date.now();
  const notice = page.getByRole('textbox', { name: 'Paragraph 6' }).first();
  await notice.fill(marker + ' for {{employeeName}}.');
  await page.getByRole('button', { name: 'Preview PDF' }).click();
  await expect(page.getByTitle('Preview of the document with your edits')).toBeVisible();
  await page.getByRole('button', { name: 'Publish…' }).click();
  await page.getByLabel('What changed').fill('End to end test');
  await page.getByRole('button', { name: `Publish version ${before + 1}` }).click();
  await expect(page.getByText('Published. New and re-opened documents')).toBeVisible();

  const published = await (await request.get('/api/templates/published', { headers: admin })).json();
  expect(published.versions.offer).toBe(before + 1);
  expect(JSON.stringify(published.overrides.offer)).toContain(marker);

  // A letter issued now carries the new wording version inside the PDF.
  const created = await (await request.post('/api/offers', { headers: admin, data: { employeeId: 'DEMO-001', letterDate: '2026-12-01' } })).json();
  for (const action of ['submit', 'approve']) expect((await request.post(`/api/offers/${created.id}/action`, { headers: admin, data: { action } })).ok()).toBe(true);
  await page.goto('/#offers?queue=review'); await page.reload();
  await page.locator(`[data-offer-id="${created.id}"]`).getByRole('button', { name: 'Open offer letter' }).click();
  await page.getByRole('button', { name: 'Issue offer', exact: true }).click();
  await expect(page.getByTitle('Issued PDF')).toBeVisible();
  const pdf = Buffer.from(await (await request.get(`/api/offers/${created.id}/pdf`, { headers: admin })).body()).toString('latin1');
  expect(pdf).toContain(`AH-WORDING:offer-${before + 1}`);

  // Roll back to the original wording: load it as a draft, then publish.
  expect((await request.post('/api/templates/offer/restore', { headers: admin, data: { version: 0 } })).ok()).toBe(true);
  expect((await request.post('/api/templates/offer/publish', { headers: admin, data: { note: 'Back to original' } })).ok()).toBe(true);
  const after = await (await request.get('/api/templates/published', { headers: admin })).json();
  expect(after.versions.offer).toBe(before + 2);
  expect(after.overrides.offer).toEqual({});
});

test('wording that cannot be printed is refused, and leaving with unsaved edits asks first', async ({ page, request }) => {
  const admin = await token(request, 'admin');
  const before = (await (await request.get('/api/templates/published', { headers: admin })).json()).versions.offer as number;
  await page.goto('/#templates');
  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Document wording' }).first()).toBeVisible();
  await page.getByRole('textbox', { name: 'Paragraph 6' }).first().fill('Unprintable \u{1F600} wording');

  const asked: string[] = [];
  page.on('dialog', dialog => { asked.push(dialog.message()); void dialog.dismiss(); });
  await page.getByRole('link', { name: 'Employees', exact: true }).click();
  await expect.poll(() => asked.length).toBe(1);
  await expect(page.getByRole('heading', { name: 'Document wording' }).first()).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Paragraph 6' }).first()).toHaveValue('Unprintable \u{1F600} wording');

  await page.getByRole('button', { name: 'Publish…' }).click();
  await page.getByRole('button', { name: `Publish version ${before + 1}` }).click();
  await expect(page.getByRole('alert').filter({ hasText: /./ }).first()).toBeVisible();
  expect((await (await request.get('/api/templates/published', { headers: admin })).json()).versions.offer).toBe(before);
});
