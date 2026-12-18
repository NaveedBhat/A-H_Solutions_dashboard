import { createHash } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';

const password = 'LocalPreview26!';

async function signIn(page: Page, account: 'admin' | 'hr', hash = '') {
  await page.goto('/' + hash);
  if (account === 'hr') await page.getByRole('tab', { name: 'HR', exact: true }).click();
  await page.getByLabel('Work email').fill(account + '@example.test');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // On a phone, signing out lives at the bottom of the Menu drawer, so the Menu button is the sign that sign-in worked.
  const phone = (page.viewportSize()?.width ?? 1280) <= 700;
  await expect(phone ? page.getByRole('button', { name: 'Menu', exact: true }) : page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
}

test('HR submits an offer, admin archives the exact PDF, and a fresh HR session retrieves it', async ({ browser, request }) => {
  const hr = await browser.newPage();
  const admin = await browser.newPage();
  const fresh = await browser.newPage();
  try {
    const noSession = await request.get('/api/offers');
    expect(noSession.status()).toBe(401);

    await signIn(hr, 'hr', '#offers');
    await hr.getByRole('button', { name: 'New offer letter' }).click();
    const picker = hr.getByLabel('Employee', { exact: true });
    await picker.fill('Amina');
    await hr.getByRole('option', { name: 'Amina Dar · DEMO-001', exact: true }).click();
    await hr.getByRole('button', { name: 'Save & preview' }).click();
    await expect(hr.getByRole('button', { name: 'Submit for approval' })).toBeEnabled();
    const submitResponse = hr.waitForResponse(response => response.url().endsWith('/action') && response.ok());
    await hr.getByRole('button', { name: 'Submit for approval' }).click();
    const submitted = await (await submitResponse).json();
    await expect(hr.getByRole('dialog').getByText('In review', { exact: false })).toBeVisible();
    await expect(hr.getByRole('button', { name: 'Approve & issue' })).toHaveCount(0);

    await signIn(admin, 'admin', '#offers?queue=review');
    const row = admin.locator(`[data-offer-id="${submitted.id}"]`);
    const open = row.getByRole('button', { name: 'Open offer letter', exact: true });
    await expect(open).toBeVisible();
    await admin.setViewportSize({ width: 390, height: 844 });
    const eye = row.getByRole('button', { name: 'Preview PDF for Amina Dar', exact: true });
    await expect(eye).toHaveCSS('height', '44px');
    await eye.click();
    const preview = admin.getByRole('dialog');
    const pages = preview.getByRole('region', { name: 'PDF pages' });
    await expect(pages.getByText('Page 6 of 6')).toBeAttached();
    await pages.hover();
    await admin.mouse.wheel(0, 730);
    await expect.poll(() => pages.evaluate(element => element.scrollTop)).toBeGreaterThan(500);
    await expect(preview.getByRole('button', { name: 'Close document' })).toBeInViewport();
    await expect(preview.getByRole('link', { name: 'Download PDF' })).toBeInViewport();
    await expect(preview.getByRole('button', { name: 'Approve & issue', exact: true })).toHaveCount(0);
    await preview.getByRole('button', { name: 'Close document' }).click();
    await admin.setViewportSize({ width: 1280, height: 720 });
    await open.click();
    const issuedRecord = admin.waitForResponse(response => response.url().includes(`/offers/${submitted.id}/action`) && response.request().method() === 'POST');
    await admin.getByRole('button', { name: 'Approve & issue', exact: true }).click();
    const issuance = await issuedRecord;
    expect(issuance.ok(), await issuance.text()).toBe(true);
    const record = await issuance.json();
    expect(record.state).toBe('issued');
    expect(record.approvedBy).toBe(record.issuedBy);
    expect(record.checksum).toMatch(/^[a-f0-9]{64}$/);
    await expect(admin.getByTitle('Issued PDF')).toBeVisible();

    const signInResponse = await request.post(
      'http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator',
      { data: { email: 'admin@example.test', password, returnSecureToken: true } },
    );
    expect(signInResponse.ok()).toBe(true);
    const { idToken } = await signInResponse.json();
    const retries = await Promise.all(Array.from({ length: 2 }, () => request.post('/api/offers/' + record.id + '/action', {
      data: { action: 'approve-and-issue' }, headers: { Authorization: 'Bearer ' + idToken },
    })));
    for (const response of retries) {
      expect(response.ok()).toBe(true);
      expect((await response.json()).checksum).toBe(record.checksum);
    }

    await signIn(fresh, 'hr', '#employees');
    await fresh.getByRole('textbox', { name: 'Search employees' }).fill('DEMO-001');
    await fresh.getByRole('button', { name: 'Amina Dar', exact: true }).click();
    await fresh.getByText('History & issued documents', { exact: true }).click();
    const archived = fresh.waitForResponse(response => response.url().includes(`/offers/${record.id}/pdf`) && response.ok());
    await fresh.locator(`[data-issued-id="${record.id}"]`).getByRole('button', { name: 'View PDF' }).click();
    const pdf = await (await archived).body();
    expect(pdf.toString('ascii', 0, 4)).toBe('%PDF');
    expect(createHash('sha256').update(pdf).digest('hex')).toBe(record.checksum);
    const pdfRoute = `/api/offers/${record.id}/pdf`;
    expect((await request.get(pdfRoute)).status()).toBe(401);
    for (const role of ['field', 'payroll']) {
      const auth = await request.post('http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator', {
        data: { email: role + '@example.test', password, returnSecureToken: true },
      });
      expect(auth.ok()).toBe(true);
      const { idToken } = await auth.json();
      expect((await request.get(pdfRoute, { headers: { Authorization: 'Bearer ' + idToken } })).status()).toBe(403);
    }
    expect((await request.get('/api/offers/' + record.id + '/pdf')).status()).toBe(401);

    const header = { Authorization: 'Bearer ' + idToken };
    const path = '/api/offers/' + record.id;
    const replacement = await request.post(path + '/revision', {
      headers: header, data: { action: 'reissue', reason: 'Update employee details' },
    });
    expect(replacement.ok(), await replacement.text()).toBe(true);
    const newOffer = await replacement.json();
    expect(newOffer).toMatchObject({ replacesId: record.id, version: 2, state: 'draft' });
    const again = await request.post(path + '/revision', {
      headers: header, data: { action: 'reissue', reason: 'Retry' },
    });
    expect((await again.json()).id).toBe(newOffer.id);
    const voided = await request.post(path + '/revision', {
      headers: header, data: { action: 'void', reason: 'Offer withdrawn' },
    });
    expect((await voided.json()).voidReason).toBe('Offer withdrawn');
    const original = await request.get(path + '/pdf', { headers: header });
    expect(createHash('sha256').update(await original.body()).digest('hex')).toBe(record.checksum);

  } finally {
    await Promise.all([hr.close(), admin.close(), fresh.close()]);
  }
});

test('admin saves a new offer for preview and issues it on mobile in one more action', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await signIn(page, 'admin', '#offers');
    await page.getByRole('button', { name: 'New offer letter' }).click();
    await page.getByLabel('Employee', { exact: true }).fill('Amina');
    await page.getByRole('option', { name: 'Amina Dar · DEMO-001', exact: true }).click();
    await page.getByRole('button', { name: 'Save & preview' }).click();
    const viewer = page.getByRole('dialog');
    await expect(viewer.getByTitle('Draft PDF preview')).toBeVisible();
    await expect(viewer.getByRole('button', { name: 'Submit for approval' })).toHaveCount(0);
    const responsePromise = page.waitForResponse(response => response.url().endsWith('/action') && response.request().method() === 'POST');
    await viewer.getByRole('button', { name: 'Approve & issue', exact: true }).click();
    const response = await responsePromise;
    expect(response.request().postDataJSON()).toEqual({ action: 'approve-and-issue' });
    expect(response.ok(), await response.text()).toBe(true);
    await expect(viewer.getByTitle('Issued PDF')).toBeVisible();
  } finally {
    await page.close();
  }
});

test('HR sees only permitted dashboard pages and can sign out on mobile', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await signIn(page, 'hr', '#payslips');
    await expect(page).toHaveURL(/#overview$/);
    const forbidden = ['payslips', 'credentials', 'staff-access', 'audit', 'templates', 'leave-requests', 'profile-corrections', 'letterhead'];
    for (const key of forbidden) {
      await page.evaluate(section => { window.location.hash = section; }, key);
      await expect(page).toHaveURL(/#overview$/);
    }
    await expect(page.getByRole('region', { name: 'Quick access' }).getByRole('link', { name: 'Official letterhead', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const navigation = page.getByRole('navigation', { name: 'Main sections' });
    for (const key of forbidden) await expect(navigation.locator(`a[href="#${key}"]`)).toHaveCount(0);
    for (const key of ['employees', 'offers', 'agreements', 'attendance', 'performance', 'projects', 'reports', 'experience', 'field-survey', 'political-survey-telecaller']) {
      await expect(navigation.locator(`a[href="#${key}"]`)).toBeVisible();
    }
    await navigation.getByRole('link', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Change password', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Office hours', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await navigation.getByRole('link', { name: 'Overview', exact: true }).click();
    await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ })).toBeVisible();
    // No sign-out in the top bar or the bottom dock on a phone; it sits at the bottom of the Menu drawer, with its text.
    await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const signOut = page.getByRole('button', { name: 'Sign Out', exact: true });
    await signOut.click();
    const confirmation = page.getByRole('dialog', { name: 'Sign out?' });
    await expect(confirmation.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await confirmation.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirmation).toBeHidden();
    await expect(signOut).toBeFocused();
    await signOut.click();
    await confirmation.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByLabel('Work email')).toBeVisible();
  } finally { await page.close(); }
});

test('dashboard loads only the active register and opens system data on demand', async ({ page }) => {
  const paths: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) paths.push(url.pathname + url.search);
  });
  await signIn(page, 'admin', '#overview');
  await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible();
  await expect(page.getByText('Refreshes every 30s')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(paths.filter(path => /^\/api\/(employees|offers)(\?|$)/.test(path))).toEqual([]);
  expect(paths).not.toContain('/api/system/status');

  await page.getByText('System administration', { exact: true }).click();
  await expect.poll(() => paths.filter(path => path === '/api/system/status').length).toBe(1);
  paths.length = 0;
  await page.goto('/#settings');
  await expect(page.getByRole('button', { name: 'Save break defaults' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(paths.filter(path => /^\/api\/(employees|offers)(\?|$)/.test(path))).toEqual([]);

  paths.length = 0;
  await page.goto('/#offers?queue=review');
  await expect.poll(() => paths.filter(path => path.startsWith('/api/offers'))).toEqual(['/api/offers?queue=review']);
  expect(paths).not.toContain('/api/employees');
});

test('administrator can navigate the main registers on a narrow screen', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await signIn(page, 'admin');
    for (const route of [
      'overview', 'employees', 'projects', 'offers', 'agreements', 'payslips', 'experience',
      'letterhead', 'government', 'credentials', 'attendance', 'performance', 'reports', 'staff-access',
    ]) {
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      const link = page.locator(`aside a[href="#${route}"]`);
      await link.click();
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('main h1:visible, main h2:visible').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    }
  } finally { await page.close(); }
});
