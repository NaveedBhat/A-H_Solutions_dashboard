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
  await page.goto('/#credentials');
  const tabs = page.getByRole('tablist', { name: 'Staff roles' });
  await expect(tabs.getByRole('tab')).toHaveText(['Admin', 'HR', 'TL']);
  await tabs.getByRole('tab', { name: 'Admin', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'HR', selected: true })).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText('Manage employee records');
  await page.keyboard.press('End');
  await expect(tabs.getByRole('tab', { name: 'TL', selected: true })).toBeFocused();
  await page.getByRole('button', { name: 'Set or reset your password' }).click();
  await expect(tabs).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to sign-in' }).click();
  async function submit(email: string) {
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(demoPassword);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  }

  await tabs.getByRole('tab', { name: 'HR', exact: true }).click();
  await submit('admin@example.test');
  await expect(page.getByRole('alert')).toContainText('This account uses the Admin tab.');
  await expect(page.getByRole('alert')).toHaveCSS('color', 'rgb(137, 31, 23)');
  await expect(page.getByRole('link', { name: 'Staff access' })).toHaveCount(0);
  await tabs.getByRole('tab', { name: 'Admin', exact: true }).click();
  await submit('hr@example.test');
  await expect(page.getByRole('alert')).toContainText('This account uses the HR tab.');
  await expect(page.getByRole('link', { name: 'Staff access' })).toHaveCount(0);
  for (const email of ['field@example.test', 'payroll@example.test']) {
    await submit(email);
    await expect(page.getByRole('alert')).toContainText('Staff sign-in is available to Admin, HR, and TL accounts only.');
    await expect(page.getByRole('tab', { name: 'Admin', exact: true })).toBeVisible();
  }
  await submit('admin@example.test');
  await expect(page.getByRole('link', { name: 'Staff access' })).toBeVisible();
  await expect(page).toHaveURL(/#overview$/);
  await expect(page.getByRole('link', { name: /TL \/ ASM credentials/i })).toHaveCount(0);
  expect(reads).toEqual([]);
  await page.getByRole('link', { name: 'Staff access' }).click();
  const accounts = page.getByRole('table', { name: 'Staff accounts' });
  await expect(accounts.getByRole('columnheader').first()).toHaveText('Email');
  const ownAccount = accounts.getByRole('row').filter({ hasText: 'Your account' });
  await expect(ownAccount.getByRole('cell').first()).toContainText('admin@example.test');
  await expect(ownAccount).toContainText('Portal Admin');
  await expect(accounts.getByText('payroll@example.test')).toHaveCount(0);
  await expect(accounts.getByText('field@example.test')).toHaveCount(0);
  await expect(accounts.getByText('Field staff', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add staff', exact: true }).click();
  await page.getByRole('button', { name: /^Role / }).click();
  await expect(page.getByRole('option')).toHaveText(['Administrator', 'HR staff', 'TL']);
  await page.getByRole('option', { name: 'HR staff', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(reads).toEqual([route]);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(ownAccount.getByText('admin@example.test')).toBeVisible();
  for (const label of ['Email', 'Staff member', 'Role', 'Access', 'Project scope']) {
    await expect(ownAccount.locator('.staff-mobile-label').filter({ hasText: new RegExp('^' + label + '$') })).toBeVisible();
  }
  await expect(ownAccount.locator('.staff-own-account')).toHaveText('Your account');
  const bounds = await accounts.boundingBox();
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
});

test('administrators can grant, change, revoke and restore access from the dashboard', async ({ browser, page, request }) => {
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
  const setup = page.waitForResponse(response => response.url().includes('/accounts:sendOobCode') && response.request().postDataJSON()?.email === email);
  await page.getByRole('button', { name: 'Grant access', exact: true }).click();
  const response = await created;
  expect(response.status(), await response.text()).toBe(201);
  const person: StaffAccount = await response.json();
  await page.getByRole('button', { name: /Show local test accounts/ }).click();
  const row = page.getByRole('row', { name: new RegExp(displayName) });
  await expect(row).toContainText('HR staff');
  expect((await request.post(route, {
    ...admin, data: { email, displayName, role: 'hr' },
  })).status()).toBe(409);
  for (const role of ['field', 'payroll']) {
    expect((await request.post(route, {
      ...admin, data: { email, displayName, role },
    })).status()).toBe(400);
  }

  const sent = await setup;
  expect(sent.request().postDataJSON()).toMatchObject({ requestType: 'PASSWORD_RESET', email });
  expect(sent.ok()).toBe(true);
  await expect(page.getByRole('status').filter({ hasText: 'The local Auth emulator generated a password setup link' })).toContainText(email);
  const codes = await request.get(emulator + '/emulator/v1/projects/demo-ah-portal/oobCodes');
  const { oobCodes } = await codes.json();
  const oobCode = oobCodes.find((entry: { email: string }) => entry.email === email).oobCode;
  const reset = await request.post(authRoute + 'resetPassword?key=local-emulator', {
    data: { oobCode, newPassword: demoPassword },
  });
  expect(reset.ok()).toBe(true);
  const staff = await token(request, email);
  expect((await (await request.get('/api/session', staff)).json()).role).toBe('hr');
  const newStaffPage = await browser.newPage();
  try {
    await newStaffPage.goto('/');
    await newStaffPage.getByRole('tab', { name: 'HR', exact: true }).click();
    await newStaffPage.getByLabel('Work email').fill(email);
    await newStaffPage.getByLabel('Password', { exact: true }).fill(demoPassword);
    await newStaffPage.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(newStaffPage.getByRole('link', { name: 'Offer letters', exact: true })).toBeVisible();
    await expect(newStaffPage.getByRole('link', { name: 'Staff access', exact: true })).toHaveCount(0);
  } finally {
    await newStaffPage.close();
  }

  await row.getByRole('button', { name: /Edit access/ }).click();
  await page.getByRole('button', { name: /^Role / }).click();
  await expect(page.getByRole('option')).toHaveText(['Administrator', 'HR staff', 'TL']);
  expect((await request.post(route + '/' + person.uid, {
    ...admin, data: { previous: { role: 'hr', active: true }, role: 'field', active: true },
  })).status()).toBe(400);
  await page.getByRole('option', { name: 'Administrator', exact: true }).click();
  await page.getByRole('button', { name: 'Save access' }).click();
  await expect(row).toContainText('Administrator');
  expect((await (await request.get('/api/session', staff)).json()).role).toBe('admin');
  expect((await request.post(route + '/' + person.uid, {
    ...admin, data: { previous: { role: 'hr', active: true }, role: 'field', active: true },
  })).status()).toBe(409);

  await row.getByRole('button', { name: 'Revoke access', exact: true }).click();
  const revoke = page.getByRole('dialog', { name: 'Revoke access?' });
  await revoke.getByRole('button', { name: 'Cancel' }).click();
  expect((await request.get('/api/session', staff)).status()).toBe(200);
  await row.getByRole('button', { name: 'Revoke access', exact: true }).click();
  await revoke.getByRole('button', { name: 'Revoke access', exact: true }).click();
  await expect(row).toContainText('Revoked');
  expect((await request.get('/api/session', staff)).status()).toBe(401);

  await row.getByRole('button', { name: 'Restore access', exact: true }).click();
  await page.getByRole('dialog', { name: 'Restore access?' }).getByRole('button', { name: 'Restore access', exact: true }).click();
  await expect(row).toContainText('Active');
  const restored = await request.get('/api/session', staff);
  expect(restored.status()).toBe(200);
  expect(await restored.json()).toMatchObject({ role: 'admin', projectIds: [] });
  const deleteBody = { type: 'staff', id: person.uid };
  expect((await request.post('/api/delete', { ...hr, data: deleteBody })).status()).toBe(403);
  expect((await request.post('/api/delete', { ...admin, data: { type: 'staff', id: admin.uid } })).status()).toBe(409);
  const deleteButton = row.getByRole('button', { name: /Delete staff account/ });
  const dialog = page.getByRole('dialog', { name: 'Delete permanently?' });
  await deleteButton.click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(row).toBeVisible();
  expect((await request.get('/api/session', staff)).status()).toBe(200);
  await deleteButton.click();
  await dialog.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(row).toHaveCount(0);
  expect((await request.get('/api/session', staff)).status()).toBe(401);
  expect((await request.post('/api/delete', { ...admin, data: deleteBody })).status()).toBe(404);
  const audit = await request.get('/api/system/audit', admin);
  const { items } = await audit.json();
  expect(items.filter((entry: { recordId: string }) => entry.recordId === person.uid).map((entry: { action: string }) => entry.action))
    .toEqual(expect.arrayContaining(['grant-staff-access', 'change-staff-role-hr-to-admin', 'revoke-staff-access', 'restore-staff-access', 'delete-staff']));
});

test('a failed setup link can be retried without creating another staff account', async ({ page, request }) => {
  const email = `access-${randomUUID()}@example.test`;
  const admin = await token(request, 'admin@example.test');
  const setupRoute = '**/accounts:sendOobCode?*';
  await page.route(setupRoute, intercept => intercept.fulfill({
    status: 400, json: { error: { message: 'TOO_MANY_ATTEMPTS_TRY_LATER' } },
  }));
  await page.goto('/#staff-access');
  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(demoPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Add staff', exact: true }).click();
  await page.getByLabel('Full name').fill('Access retry test');
  await page.getByLabel('Work email').fill(email);
  const created = page.waitForResponse(response => response.url().endsWith(route) && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Grant access', exact: true }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const person: StaffAccount = await response.json();
  try {
    const warning = page.getByRole('alert').filter({ hasText: 'The password setup link could not be sent' });
    await expect(warning).toContainText(`Access is active for ${email}`);
    await page.unroute(setupRoute);
    const sent = page.waitForResponse(result => result.url().includes('/accounts:sendOobCode') && result.ok());
    await warning.getByRole('button', { name: 'Retry sending setup link' }).click();
    await sent;
    await expect(warning).toHaveCount(0);
    await page.getByRole('button', { name: /Show local test accounts/ }).click();
    const matching = page.getByRole('row').filter({ hasText: email });
    await expect(matching).toHaveCount(1);
    await expect(matching).toContainText('Active');
  } finally {
    const deleted = await request.post('/api/delete', { ...admin, data: { type: 'staff', id: person.uid } });
    expect(deleted.ok()).toBe(true);
  }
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


test('TL signs in and can view only the four assigned registers', async ({ browser, page, request }) => {
  const email = `access-${randomUUID()}@example.test`;
  const admin = await token(request, 'admin@example.test');
  await page.goto('/#staff-access');
  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(demoPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Add staff', exact: true }).click();
  await page.getByRole('textbox', { name: 'Full name' }).fill('Sample Team Lead');
  await page.getByRole('textbox', { name: 'Work email' }).fill(email);
  await page.getByRole('button', { name: /^Role / }).click();
  await page.getByRole('option', { name: 'TL', exact: true }).click();
  const created = page.waitForResponse(response => response.url().endsWith(route) && response.request().method() === 'POST');
  const setup = page.waitForResponse(response => response.url().includes('/accounts:sendOobCode') && response.request().postDataJSON()?.email === email);
  await page.getByRole('button', { name: 'Grant access', exact: true }).click();
  const response = await created;
  expect(response.status(), await response.text()).toBe(201);
  const account: StaffAccount = await response.json();
  try {
    expect(account.role).toBe('tl');
    expect((await setup).ok()).toBe(true);
    const codes = await request.get(emulator + '/emulator/v1/projects/demo-ah-portal/oobCodes');
    const { oobCodes } = await codes.json();
    const oobCode = oobCodes.find((entry: { email: string }) => entry.email === email).oobCode;
    const reset = await request.post(authRoute + 'resetPassword?key=local-emulator', {
      data: { oobCode, newPassword: demoPassword },
    });
    expect(reset.ok()).toBe(true);
    const tl = await token(request, email);
    for (const path of ['/api/modules/attendance', '/api/modules/performance', '/api/modules/reports', '/api/leave-requests']) {
      expect((await request.get(path, tl)).status()).toBe(200);
      expect((await request.post(path, { ...tl, data: {} })).status()).toBe(403);
    }
    const options = await request.get('/api/modules/performance/options', tl);
    expect(options.ok()).toBe(true);
    const { employees } = await options.json();
    expect(employees).toContainEqual({ id: 'DEMO-001', label: 'Amina Dar · DEMO-001', manager: 'Demo manager' });
    expect(employees.every((employee: object) => Object.keys(employee).every(key => ['id', 'label', 'manager'].includes(key)))).toBe(true);
    for (const path of ['/api/employees', '/api/staff-access', '/api/modules/credentials', '/api/modules/payslips', '/api/modules/deployed-employees', '/api/leave-policy']) {
      expect((await request.get(path, tl)).status()).toBe(403);
    }

    const tlPage = await browser.newPage();
    try {
      await tlPage.goto('/#employees');
      await tlPage.getByRole('tab', { name: 'TL', exact: true }).click();
      await tlPage.getByLabel('Work email').fill(email);
      await tlPage.getByLabel('Password', { exact: true }).fill(demoPassword);
      await tlPage.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(tlPage).toHaveURL(/#attendance$/);
      const nav = tlPage.getByRole('navigation', { name: 'Main sections' });
      const pages = [
        ['Daily attendance', '/api/modules/attendance'],
        ['Performance tracking', '/api/modules/performance'],
        ['Jio Fiber Reports', '/api/modules/reports'],
        ['Leave requests', '/api/leave-requests'],
      ];
      await expect(nav.getByRole('link')).toHaveText(pages.map(([name]) => name));
      await expect(tlPage.getByRole('button', { name: 'Record an exception' })).toHaveCount(0);
      for (const [name, path] of pages.slice(1)) {
        const loaded = tlPage.waitForResponse(result => new URL(result.url()).pathname === path);
        await nav.getByRole('link', { name, exact: true }).click();
        expect((await loaded).ok()).toBe(true);
      }
      await expect(tlPage.getByRole('heading', { name: 'Leave requests', exact: true })).toBeVisible();
      await expect(tlPage.getByRole('heading', { name: 'Leave policy' })).toHaveCount(0);
      await expect(tlPage.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);
    } finally {
      await tlPage.close();
    }
    await page.getByRole('button', { name: /Show local test accounts/ }).click();
    const row = page.getByRole('row').filter({ hasText: email });
    await row.getByRole('button', { name: 'Revoke access', exact: true }).click();
    await page.getByRole('dialog', { name: 'Revoke access?' }).getByRole('button', { name: 'Revoke access', exact: true }).click();
    await expect(row).toContainText('Revoked');
    expect((await request.get('/api/session', tl)).status()).toBe(401);
    await row.getByRole('button', { name: 'Restore access', exact: true }).click();
    await page.getByRole('dialog', { name: 'Restore access?' }).getByRole('button', { name: 'Restore access', exact: true }).click();
    await expect(row).toContainText('Active');
    expect(await (await request.get('/api/session', tl)).json()).toMatchObject({ role: 'tl' });
  } finally {
    const deleted = await request.post('/api/delete', { ...admin, data: { type: 'staff', id: account.uid } });
    expect(deleted.ok(), await deleted.text()).toBe(true);
  }
});
