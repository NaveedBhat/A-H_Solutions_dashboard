import { randomUUID } from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';

const password = 'LocalPreview26!';
async function token(request: APIRequestContext, account: string) {
  const response = await request.post('http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator',
    { data: { email: account + '@example.test', password, returnSecureToken: true } });
  return { Authorization: 'Bearer ' + (await response.json()).idToken };
}

test('only never-issued documents can be discarded, by an administrator, with a reason, and removal is permanent', async ({ request }) => {
  const admin = await token(request, 'admin'), hr = await token(request, 'hr');
  const draft = async () => (await (await request.post('/api/offers', { headers: admin, data: { employeeId: 'DEMO-001', letterDate: '2026-12-01' } })).json()).id as string;
  const discard = (id: string, data: object = { action: 'discard', reason: 'Started by mistake' }, headers = admin) =>
    request.post(`/api/offers/${id}/revision`, { headers, data });

  const first = await draft();
  expect((await discard(first, { action: 'discard', reason: 'x' }, hr)).status()).toBe(403);
  expect((await discard(first, { action: 'discard' })).status()).toBe(400);
  const done = await discard(first);
  expect(done.ok()).toBe(true);
  expect(await done.json()).toEqual({ discarded: true, id: first });
  expect((await request.get(`/api/offers/${first}/record`, { headers: admin })).status()).toBe(404);
  expect((await discard(first)).status()).toBe(404);
  const listed = await (await request.get('/api/offers', { headers: admin })).json();
  expect(listed.items.some((item: { id: string }) => item.id === first)).toBe(false);

  const backup = await (await request.get('/api/system/backup?collection=portalDiscarded', { headers: admin })).json();
  expect(backup.items.some((item: { id: string }) => item.id === 'portalOffers:' + first)).toBe(false);

  // A document in review can be discarded; an approved one cannot.
  const reviewed = await draft();
  expect((await request.post(`/api/offers/${reviewed}/action`, { headers: admin, data: { action: 'submit' } })).ok()).toBe(true);
  expect((await discard(reviewed)).ok()).toBe(true);
  const approved = await draft();
  for (const action of ['submit', 'approve']) await request.post(`/api/offers/${approved}/action`, { headers: admin, data: { action } });
  const refused = await discard(approved);
  expect(refused.status()).toBe(409);
  expect((await refused.json()).error).toMatch(/Only drafts/);
  expect((await request.get(`/api/offers/${approved}/record`, { headers: admin })).ok()).toBe(true);

  // Other document types use the same rule.
  const letter = await request.post('/api/modules/experience', { headers: admin, data: { employeeId: 'DEMO-001', date: '2026-12-02', endDate: '2026-12-01', notes: '' } });
  expect(letter.ok(), await letter.text()).toBe(true);
  const { id } = await letter.json();
  expect((await request.post(`/api/modules/experience/${id}/revision`, { headers: admin, data: { action: 'discard', reason: 'Wrong person' } })).ok()).toBe(true);
  expect((await request.get(`/api/modules/experience/${id}/record`, { headers: admin })).status()).toBe(404);
});

test('discarding a replacement draft frees the original to be reissued again', async ({ page, request }) => {
  const admin = await token(request, 'admin');
  const employeeId = 'OFFER-' + randomUUID().slice(0, 8).toUpperCase();
  const employee = await request.post('/api/employees', { headers: admin, data: {
    code: employeeId, name: 'Offer history test', title: 'Operations Associate', department: 'Operations',
    manager: 'Demo manager', location: 'Srinagar', project: 'Unassigned', joiningDate: '2026-11-01',
    status: 'Active', compensation: { model: 'fixed', base: 2400000, housing: 600000, allowances: 100000 },
  } });
  expect(employee.ok(), await employee.text()).toBe(true);
  async function offerIds(view: 'current' | 'history' | 'voided') {
    const response = await request.get('/api/offers?' + new URLSearchParams({ view, q: employeeId }), { headers: admin });
    expect(response.ok()).toBe(true);
    return (await response.json()).items.map((item: { id: string }) => item.id);
  }
  const initial = await offerIds('current');
  expect(initial).toHaveLength(1);
  const originalId = initial[0];
  for (const action of ['submit', 'approve']) expect((await request.post(`/api/offers/${originalId}/action`, { headers: admin, data: { action } })).ok()).toBe(true);
  await page.goto('/#offers?queue=review');
  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await page.reload();
  await page.locator(`[data-offer-id="${originalId}"]`).getByRole('button', { name: 'Open offer letter' }).click();
  await page.getByRole('button', { name: 'Issue offer', exact: true }).click();
  await expect(page.getByTitle('Issued PDF')).toBeVisible();

  const replacement = await (await request.post(`/api/offers/${originalId}/revision`, { headers: admin, data: { action: 'reissue', reason: 'Salary corrected' } })).json();
  expect((await (await request.get(`/api/offers/${originalId}/record`, { headers: admin })).json()).replacementId).toBe(replacement.id);
  expect(await offerIds('current')).toEqual([replacement.id]);
  expect(await offerIds('history')).toEqual([originalId]);
  expect(await offerIds('voided')).toEqual([]);
  expect((await request.post(`/api/offers/${replacement.id}/revision`, { headers: admin, data: { action: 'discard', reason: 'Not needed' } })).ok()).toBe(true);
  expect((await (await request.get(`/api/offers/${originalId}/record`, { headers: admin })).json()).replacementId).toBeUndefined();
  expect(await offerIds('current')).toEqual([originalId]);
  expect(await offerIds('history')).toEqual([]);
  // The original can now be reissued afresh, and an issued document still cannot be discarded.
  expect((await request.post(`/api/offers/${originalId}/revision`, { headers: admin, data: { action: 'reissue', reason: 'Try again' } })).status()).toBe(201);
  const issued = await request.post(`/api/offers/${originalId}/revision`, { headers: admin, data: { action: 'discard', reason: 'No' } });
  expect(issued.status()).toBe(409);
});
