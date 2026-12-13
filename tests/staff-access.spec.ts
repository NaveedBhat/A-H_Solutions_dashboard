import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import type { StaffAccount } from '../shared/staffAccess';

const emulator = 'http://127.0.0.1:9191';
const authRoute = emulator + '/identitytoolkit.googleapis.com/v1/accounts:';
const demoPassword = 'LocalPreview26!';
const route = '/api/staff-access';

async function token(request: APIRequestContext, email: string, password = demoPassword) {
  const response = await request.post(authRoute + 'signInWithPassword?key=local-emulator', {
    data: { email, password, returnSecureToken: true },
  });
  expect(response.ok()).toBe(true);
  const { idToken, localId } = await response.json();
  return { uid: localId as string, headers: { Authorization: 'Bearer ' + idToken } };
}

test('role tabs are keyboard accessible and staff data loads only in Staff access', async ({ page }) => {
  const reads: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname.startsWith(route)) reads.push(url.pathname);
  });
  await page.goto('/');
  const tabs = page.getByRole('tablist', { name: 'Staff roles' });
  await expect(tabs.getByRole('tab')).toHaveCount(4);
  await tabs.getByRole('tab', { name: 'Administrator' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'HR staff', selected: true })).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText('Manage employee records');
  await page.keyboard.press('End');
  await expect(tabs.getByRole('tab', { name: 'Field staff', selected: true })).toBeFocused();
  await page.getByRole('button', { name: 'Set or reset your password' }).click();
  await expect(tabs).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to sign-in' }).click();
  await tabs.getByRole('tab', { name: 'Payroll staff' }).click();

  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(demoPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Staff access' })).toBeVisible();
  expect(reads).toEqual([]);
  await page.getByRole('link', { name: 'Staff access' }).click();
  await expect(page.getByRole('row', { name: /Portal Admin Administrator Active Your account/ })).toBeVisible();
  expect(reads).toEqual([route]);
});

test('administrators can grant, change, revoke and restore access from the dashboard', async ({ page, request }) => {
  const email = `access-${randomUUID()}@example.test`;
  const displayName = 'Access test ' + email.slice(7, 15);
  const admin = await token(request, 'admin@example.test');
  const hr = await token(request, 'hr@example.test');
  expect((await request.get(route)).status()).toBe(401);
  expect((await request.get(route, hr)).status()).toBe(403);
  expect((await request.post(route, { ...hr, data: { email, displayName, role: 'admin' } })).status()).toBe(403);
  expect((await request.post(route + '/' + admin.uid, {
    ...admin, data: { previous: { role: 'admin', active: true }, role: 'hr', active: false },
  })).status()).toBe(409);

  await page.goto('/#staff-access');
  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(demoPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Add staff', exact: true }).click();
  await page.getByRole('textbox', { name: 'Full name' }).fill(displayName);
  await page.getByRole('textbox', { name: 'Work email' }).fill(email);
  const created = page.waitForResponse(response => response.url().endsWith(route) && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Grant access', exact: true }).click();
  const response = await created;
  expect(response.status(), await response.text()).toBe(201);
  const person: StaffAccount = await response.json();
  const row = page.getByRole('row', { name: new RegExp(displayName) });
  await expect(row).toContainText('HR staff');
  expect((await request.post(route, {
    ...admin, data: { email, displayName, role: 'payroll' },
  })).status()).toBe(409);

  const sent = await request.post(authRoute + 'sendOobCode?key=local-emulator', {
    data: { requestType: 'PASSWORD_RESET', email },
  });
  expect(sent.ok()).toBe(true);
  const codes = await request.get(emulator + '/emulator/v1/projects/demo-ah-portal/oobCodes');
  const { oobCodes } = await codes.json();
  const oobCode = oobCodes.find((entry: { email: string }) => entry.email === email).oobCode;
  const reset = await request.post(authRoute + 'resetPassword?key=local-emulator', {
    data: { oobCode, newPassword: demoPassword },
  });
  expect(reset.ok()).toBe(true);
  const staff = await token(request, email);
  expect((await (await request.get('/api/session', staff)).json()).role).toBe('hr');

  await row.getByRole('button', { name: /Edit access/ }).click();
  await page.getByRole('button', { name: /^Role / }).click();
  await page.getByRole('option', { name: 'Payroll staff', exact: true }).click();
  await page.getByRole('button', { name: 'Save access' }).click();
  await expect(row).toContainText('Payroll staff');
  expect((await (await request.get('/api/session', staff)).json()).role).toBe('payroll');
  expect((await request.post(route + '/' + person.uid, {
    ...admin, data: { previous: { role: 'hr', active: true }, role: 'field', active: true },
  })).status()).toBe(409);

  await row.getByRole('button', { name: /Edit access/ }).click();
  await page.getByRole('button', { name: /^Access / }).click();
  await page.getByRole('option', { name: 'Revoked', exact: true }).click();
  await page.getByRole('button', { name: 'Save access' }).click();
  await expect(row).toContainText('Revoked');
  expect((await request.get('/api/session', staff)).status()).toBe(401);

  await row.getByRole('button', { name: /Edit access/ }).click();
  await page.getByRole('button', { name: /^Access / }).click();
  await page.getByRole('option', { name: 'Active', exact: true }).click();
  await page.getByRole('button', { name: 'Save access' }).click();
  await expect(row).toContainText('Active');
  expect((await request.get('/api/session', staff)).status()).toBe(200);
  const audit = await request.get('/api/system/audit', admin);
  const { items } = await audit.json();
  expect(items.filter((entry: { recordId: string }) => entry.recordId === person.uid).map((entry: { action: string }) => entry.action))
    .toEqual(expect.arrayContaining(['grant-staff-access', 'change-staff-role-hr-to-payroll', 'revoke-staff-access', 'restore-staff-access']));
});

test('a concurrent revocation cannot be saved by an administrator who has just lost access', async ({ request }) => {
  const admin = await token(request, 'admin@example.test');
  async function addAdministrator() {
    const email = `admin-${randomUUID()}@example.test`;
    const registered = await request.post(authRoute + 'signUp?key=local-emulator', {
      data: { email, password: demoPassword, returnSecureToken: true },
    });
    expect(registered.ok()).toBe(true);
    const account = await token(request, email);
    expect((await request.get('/api/session', account)).status()).toBe(401);
    const grant = { ...admin, data: { email, displayName: email, role: 'admin' } };
    expect((await request.post(route, grant)).status()).toBe(409);
    const verified = await request.post(authRoute + 'update?key=local-emulator', {
      headers: { Authorization: 'Bearer owner' }, data: { localId: account.uid, emailVerified: true },
    });
    expect(verified.ok(), await verified.text()).toBe(true);
    const granted = await request.post(route, grant);
    expect(granted.status(), await granted.text()).toBe(201);
    expect((await granted.json()).uid).toBe(account.uid);
    return account;
  }
  const first = await addAdministrator();
  const second = await addAdministrator();
  const data = { previous: { role: 'admin', active: true }, role: 'admin', active: false };
  const results = await Promise.all([
    request.post(route + '/' + second.uid, { ...first, data }),
    request.post(route + '/' + first.uid, { ...second, data }),
  ]);
  const statuses = results.map(response => response.status()).sort();
  expect(statuses[0]).toBe(200);
  expect([401, 409]).toContain(statuses[1]);
  const sessions = await Promise.all([request.get('/api/session', first), request.get('/api/session', second)]);
  expect(sessions.map(response => response.status()).sort()).toEqual([200, 401]);
});
