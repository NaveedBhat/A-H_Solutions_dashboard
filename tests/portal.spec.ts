import { createHash, randomUUID } from 'node:crypto';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { offerEngagementLabels } from '../shared/domain';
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
    await hr.getByRole('button', { name: /^Employee — Enter details manually/ }).click();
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
    const firstPageCaption = pages.getByText(/^Page 1 of \d+$/);
    await expect(firstPageCaption).toBeAttached();
    const pageCount = Number((await firstPageCaption.textContent())?.split(' ').at(-1));
    expect(pageCount).toBeGreaterThan(1);
    await expect(pages.getByText(`Page ${pageCount} of ${pageCount}`, { exact: true })).toBeAttached();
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
    await expect(fresh.getByRole('heading', { name: 'History & issued documents' })).toBeVisible();
    const archived = fresh.waitForResponse(response => response.url().includes(`/offers/${record.id}/pdf`) && response.ok());
    await fresh.locator(`[data-issued-id="${record.id}"]`).getByRole('button', { name: 'Offer Letter', exact: true }).click();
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
    await expect(page.locator('.employee-form').getByLabel('Full name')).toBeVisible();
    await page.getByRole('button', { name: /^Employee — Enter details manually/ }).click();
    const choices = page.getByRole('listbox', { name: 'Employee' });
    await expect(choices.getByRole('option', { name: 'Amina Dar · DEMO-001', exact: true })).toBeAttached();
    await choices.getByRole('option', { name: 'Amina Dar · DEMO-001', exact: true }).click();
    await expect(choices).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const form = page.locator('.employee-form');
    await form.getByRole('button', { name: /^Compensation model/ }).click();
    await page.getByRole('option', { name: 'Target-Based', exact: true }).click();
    await form.getByLabel('Monthly base salary (INR)', { exact: true }).fill('20000');
    await form.getByLabel('Monthly incentive (INR)', { exact: true }).fill('4000');
    await form.getByLabel('Monthly target', { exact: true }).fill('40');
    const saved = page.waitForResponse(response => response.url().endsWith('/api/offers') && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Save & preview' }).click();
    const offer = await (await saved).json();
    expect(offer).not.toHaveProperty('engagement');
    expect(offer.employee.compensation).toEqual({ model: 'target', base: 2000000, incentive: 400000, monthlyTarget: 40 });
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
    for (const key of ['employees', 'offers', 'agreements', 'attendance', 'performance', 'projects', 'reports', 'experience']) {
      await expect(navigation.locator(`a[href="#${key}"]`)).toBeVisible();
    }
    await expect(navigation.locator('a[href="#field-survey"], a[href="#political-survey-telecaller"]')).toHaveCount(0);
    await navigation.getByRole('link', { name: 'Offer letters', exact: true }).click();
    await expect(page.getByRole('navigation', { name: 'Offer letter types' }).getByRole('link')).toHaveCount(4);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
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
      'letterhead', 'government', 'attendance', 'performance', 'reports', 'staff-access',
    ]) {
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await expect(page.locator('aside a[href="#credentials"]')).toHaveCount(0);
      const link = page.locator(`aside a[href="#${route}"]`);
      await link.click();
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('main h1:visible, main h2:visible').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    }
  } finally { await page.close(); }
});


test('attendance loading fits a 320px mobile screen', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
  let releaseAttendance!: () => void;
  const pendingAttendance = new Promise<void>(resolve => { releaseAttendance = resolve; });
  try {
    await page.route(/\/api\/modules\/attendance(?:\?|$)/, async route => {
      await pendingAttendance;
      await route.continue();
    });
    await signIn(page, 'admin', '#attendance');
    const placeholder = page.locator('.attendance-log .skeleton-table');
    await expect(placeholder).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    releaseAttendance();
    await expect(placeholder).toBeHidden();
  } finally {
    releaseAttendance();
    await page.close();
  }
});

for (const width of [1440, 390]) {
  test(`Official Letterhead scrolls over the inline PDF at ${width}px`, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: width === 390, hasTouch: width === 390 });
    try {
      await signIn(page, 'admin', '#letterhead');
      await page.locator('.letterhead-pdf-preview canvas').first().hover();
      const offset = () => page.evaluate(() => window.scrollY);
      const before = await offset();
      await page.mouse.wheel(0, -100);
      await expect.poll(offset).toBeLessThan(before);
      const above = await offset();
      await page.mouse.wheel(0, 100);
      await expect.poll(offset).toBeGreaterThan(above);
    } finally {
      await page.close();
    }
  });
}


test('manual offers add or link an employee on issuance and View documents opens their full archive', async ({ browser, request }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    const authenticated = await request.post('http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator', {
      data: { email: 'admin@example.test', password, returnSecureToken: true },
    });
    expect(authenticated.ok()).toBe(true);
    const headers = { Authorization: 'Bearer ' + (await authenticated.json()).idToken };
    const suffix = randomUUID().slice(0, 8);
    const name = 'Manual Offer ' + suffix;
    const code = 'OFFER-' + suffix.toUpperCase();
    const email = suffix + '@example.test';
    const employee = {
      code, name, email, title: 'Operations Associate', department: 'Operations', location: 'Srinagar',
      manager: 'Sample Manager', project: 'Unassigned', joiningDate: '2026-12-10',
      compensation: { model: 'fixed', base: 2000000, housing: 0, allowances: 0 },
    };
    const directory = async () => {
      const response = await request.get('/api/employees?q=' + suffix, { headers });
      expect(response.ok(), await response.text()).toBe(true);
      return (await response.json()).items;
    };
    await signIn(page, 'admin', '#offers');
    await page.getByRole('button', { name: 'New offer letter' }).click();
    const form = page.locator('.employee-form');
    const nextCode = await request.get('/api/employees/next-code', { headers });
    expect(nextCode.ok(), await nextCode.text()).toBe(true);
    const employeeId = form.getByLabel('Employee ID', { exact: true });
    await expect(employeeId).toHaveValue((await nextCode.json()).code);
    const models = form.getByRole('button', { name: /^Compensation model/ });
    await models.click();
    await expect(page.getByRole('listbox').getByRole('option')).toHaveText(['On-Roll (Fixed Salary)', 'Target-Based']);
    await page.getByRole('option', { name: 'On-Roll (Fixed Salary)', exact: true }).click();
    await employeeId.fill('DEMO-001');
    await expect(employeeId).toHaveAttribute('aria-invalid', 'true');
    await expect(form.getByRole('alert')).toContainText('This Employee ID is already in use.');
    await expect(form.getByRole('button', { name: 'Save & preview' })).toBeDisabled();

    for (const [label, value] of [
      ['Employee ID', code], ['Full name', name], ['Email', email], ['Joining date', employee.joiningDate],
      ['Department', employee.department], ['Position / Designation', employee.title], ['Location', employee.location],
      ['Reporting manager', employee.manager], ['Assigned project', employee.project], ['Base salary (INR)', '20000'],
    ]) await form.getByLabel(label, { exact: true }).fill(value);
    const draftResponse = page.waitForResponse(response => response.url().endsWith('/api/offers') && response.request().method() === 'POST');
    await form.getByRole('button', { name: 'Save & preview' }).click();
    const saved = await draftResponse;
    expect(saved.ok(), await saved.text()).toBe(true);
    const draft = await saved.json();
    expect(draft.state).toBe('draft');
    expect(await directory()).toEqual([]);
    const issue = (id: string, action: string) => request.post(`/api/offers/${id}/action`, { headers, data: { action } });
    for (const action of ['submit', 'approve']) {
      const response = await issue(draft.id, action);
      expect(response.ok(), await response.text()).toBe(true);
      expect(await directory()).toEqual([]);
    }
    const response = await issue(draft.id, 'issue');
    expect(response.ok(), await response.text()).toBe(true);
    expect((await response.json()).employee.id).toBe(code);
    expect(await directory()).toMatchObject([{ id: code, email }]);

    const duplicate = await request.post('/api/offers', { headers, data: {
      employee: { ...employee, code: 'OTHER-' + suffix, email: email.toUpperCase(), title: 'Team Lead' },
      letterDate: '2026-12-18',
    } });
    expect(duplicate.ok(), await duplicate.text()).toBe(true);
    const second = await duplicate.json();
    const repeat = await issue(second.id, 'approve-and-issue');
    expect(repeat.ok(), await repeat.text()).toBe(true);
    expect((await repeat.json()).employee).toMatchObject({ id: code, code, title: 'Team Lead' });
    expect(await directory()).toMatchObject([{ id: code, title: employee.title }]);

    const survey = await request.post('/api/modules/field-survey', { headers, data: {
      title: name, reference: 'AHS/FS/' + suffix, date: '2026-12-15', startDate: '2026-12-10', joiningDate: employee.joiningDate,
      email, phone: '', address: '', stipend: 1200000, position: 'Field Enumerator', area: 'Srinagar', paymentBasis: 'Fixed Stipend',
    } });
    expect(survey.ok(), await survey.text()).toBe(true);
    const { id: surveyId } = await survey.json();
    const letter = await request.post(`/api/modules/field-survey/${surveyId}/action`, { headers, data: { action: 'approve-and-issue' } });
    expect(letter.ok(), await letter.text()).toBe(true);

    await page.goto('/#employees');
    await page.getByRole('textbox', { name: 'Search employees' }).fill(suffix);
    const row = page.getByRole('row').filter({ hasText: name });
    await row.getByRole('button', { name: `Open issued documents for ${name}`, exact: true }).click();
    const chooser = page.getByRole('dialog', { name: 'Choose a document' });
    await expect(chooser.getByRole('button', { name: /^Offer Letter/ })).toHaveCount(2);
    const surveyChoice = chooser.getByRole('button', { name: /^Field Election Survey Letter/ });
    await expect(surveyChoice.locator('svg[aria-hidden="true"]')).toBeVisible();
    await expect(chooser).toBeInViewport({ ratio: 1 });
    const mobileChoice = await surveyChoice.boundingBox();
    expect(mobileChoice!.height).toBeGreaterThanOrEqual(44);
    expect(mobileChoice!.x + mobileChoice!.width).toBeLessThanOrEqual(390);
    await surveyChoice.click();
    await expect(chooser).toHaveCount(0);
    const preview = page.getByRole('dialog');
    await expect(preview.getByRole('link', { name: 'Download PDF' })).toBeVisible();
    await preview.getByRole('button', { name: 'Close document' }).click();
    await row.getByRole('button', { name: 'View documents', exact: true }).click();
    const archive = page.locator('.employee-profile-history');
    await expect(archive.getByRole('heading', { name: 'History & issued documents' })).toBeVisible();
    await expect(archive.getByRole('button', { name: 'Offer Letter', exact: true })).toHaveCount(2);
    const surveyRow = archive.locator(`[data-issued-id="${surveyId}"]`);
    await expect(surveyRow.getByRole('heading', { name: 'Field Election Survey Letter', exact: true })).toBeVisible();
    const surveyButton = surveyRow.getByRole('button', { name: 'Field Election Survey Letter', exact: true });
    await expect(surveyButton.locator('svg')).toHaveCount(0);
    await expect(surveyButton).not.toHaveCSS('background-color', await archive.getByRole('button', { name: 'Offer Letter', exact: true }).first().evaluate(button => getComputedStyle(button).backgroundColor));
    await surveyButton.click();
    await expect(page.getByRole('dialog').getByRole('link', { name: 'Download PDF' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole('button', { name: 'Close document' }).click();

    await page.setViewportSize({ width: 1440, height: 900 });
    await row.getByRole('button', { name: `Open issued documents for ${name}`, exact: true }).click();
    await expect(chooser).toBeInViewport();
    const offerChoice = chooser.getByRole('button', { name: /^Offer Letter/ }).first();
    const background = await offerChoice.evaluate(button => getComputedStyle(button).backgroundColor);
    expect((await offerChoice.boundingBox())!.height).toBeLessThan(55);
    await offerChoice.hover();
    await expect(offerChoice).toHaveCSS('filter', 'brightness(1.14)');
    await expect(offerChoice).toHaveCSS('background-color', background);
    await expect(offerChoice).toHaveCSS('color', 'rgb(255, 255, 255)');
    await offerChoice.click();
    await expect(page.getByRole('dialog', { name: `Offer letter · ${name}` })).toBeVisible();
  } finally {
    await page.close();
  }
});


for (const [width, model, key] of [[1440, 'Target-linked pay', 'target-linked'], [390, 'Fixed stipend', 'stipend']] as const) {
  test(`onboarding saves ${model} and shows it in the directory at ${width}px`, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    const suffix = randomUUID().slice(0, 8);
    const id = 'PAY-QA-' + suffix.toUpperCase();
    const name = 'Onboarding Pay ' + suffix;
    try {
      await signIn(page, 'admin', '#employees');
      await page.getByRole('button', { name: 'Add Employee', exact: true }).click();
      const form = page.locator('.employee-form');
      await form.getByRole('button', { name: /^Compensation model/ }).click();
      await expect(page.getByRole('option', { name: 'On-Roll (Fixed Salary)', exact: true })).toBeVisible();
      await expect(page.getByRole('option', { name: 'Target-Based', exact: true })).toBeVisible();
      await page.getByRole('option', { name: model, exact: true }).click();
      for (const [label, value] of [
        ['Employee ID', id], ['Full name', name], ['Department', 'Operations'],
        ['Position / Designation', 'Associate'], ['Location', 'Srinagar'], ['Reporting manager', 'Sample manager'],
      ]) await form.getByLabel(label, { exact: true }).fill(value);
      await form.getByLabel(key === 'target-linked' ? 'Monthly pay at target (INR)' : 'Fixed stipend (INR)', { exact: true }).fill('22000');
      if (key === 'target-linked') await form.getByLabel('Monthly activation target', { exact: true }).fill('390');
      await expect(form.getByRole('button', { name: 'Save & View Offer Letters' })).toHaveCount(0);
      const saved = page.waitForResponse(response => new URL(response.url()).pathname === '/api/employees' && response.request().method() === 'POST');
      await form.getByRole('button', { name: 'Save employee', exact: true }).click();
      const response = await saved;
      expect(response.ok(), await response.text()).toBe(true);
      expect(await response.json()).toMatchObject({ manualEngagementPay: { model: key, amount: 2200000 } });

      await page.getByRole('textbox', { name: 'Search employees' }).fill(suffix);
      await page.getByRole('button', { name: /^Compensation model filter/ }).click();
      await page.getByRole('option', { name: model, exact: true }).click();
      const row = page.getByRole('row').filter({ hasText: name });
      await expect(row.locator('[data-label="Salary layout"]')).toContainText(model);
      await expect(row.locator('[data-label="Salary layout"]')).toContainText('₹22,000.00');

      await row.getByRole('button', { name: `Open issued documents for ${name}`, exact: true }).click();
      const empty = page.getByRole('dialog', { name: 'Issued documents' });
      await expect(empty.getByText('No documents have been issued for this employee.')).toBeVisible();
      await expect(empty).toBeInViewport({ ratio: 1 });
      await empty.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(empty).toHaveCount(0);
      await row.getByRole('button', { name: `Open issued documents for ${name}`, exact: true }).click();
      await expect(empty).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(empty).toHaveCount(0);

      await row.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
      const employeeCode = form.getByLabel('Employee ID', { exact: true });
      await expect(employeeCode).toHaveValue(id);
      await employeeCode.fill('DEMO-001');
      await expect(employeeCode).toHaveAttribute('aria-invalid', 'true');
      await expect(form.getByRole('alert')).toContainText('This Employee ID is already in use.');
      await employeeCode.fill(id + '-UPDATED');
      await expect(employeeCode).not.toHaveAttribute('aria-invalid', 'true');
      await form.getByRole('button', { name: /^Compensation model/ }).click();
      await page.getByRole('option', { name: 'On-Roll (Fixed Salary)', exact: true }).click();
      await form.getByLabel('Base salary (INR)', { exact: true }).fill('20000');
      const edited = page.waitForResponse(response => new URL(response.url()).pathname === '/api/employees/' + id && response.request().method() === 'POST');
      await form.getByRole('button', { name: 'Save employee', exact: true }).click();
      const changed = await edited;
      expect(changed.ok(), await changed.text()).toBe(true);
      const employee = await changed.json();
      expect(employee).toMatchObject({ id, code: id + '-UPDATED' });
      expect(employee).not.toHaveProperty('manualEngagementPay');
      expect(employee.compensation.base).toBe(2000000);
      await expect(row).toHaveCount(0);
      await page.getByRole('button', { name: /^Compensation model filter/ }).click();
      await page.getByRole('option', { name: 'On-Roll', exact: true }).click();
      await expect(row.locator('[data-label="Salary layout"]')).toContainText('₹20,000.00 monthly gross');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    } finally {
      await page.close();
    }
  });
}


test('a deployment optionally links an existing employee and keeps its own payroll and salary', async ({ browser, request }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    const auth = await request.post('http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator', {
      data: { email: 'admin@example.test', password, returnSecureToken: true },
    });
    expect(auth.ok()).toBe(true);
    const headers = { Authorization: 'Bearer ' + (await auth.json()).idToken };
    const code = 'LINK-QA-' + randomUUID().slice(0, 8).toUpperCase();
    const name = 'Deployment ' + code;
    const employee = await request.post('/api/employees', { headers, data: {
      code, name, title: 'Associate', department: 'Operations', location: 'Srinagar', manager: 'Sample Manager',
      project: 'Unassigned', joiningDate: '2026-12-10', phone: '0194 234 5678', status: 'On leave',
      compensation: { model: 'fixed', base: 3000000, housing: 0, allowances: 0 },
    } });
    expect(employee.ok(), await employee.text()).toBe(true);
    const original = await employee.json();
    await signIn(page, 'admin', '#deployed-employees');
    await page.getByRole('button', { name: 'Add employee', exact: true }).click();
    const form = page.locator('.deployed-employee-form');
    await form.getByRole('combobox', { name: 'Existing employee' }).fill(code);
    await page.getByRole('option', { name: name + ' · ' + code, exact: true }).click();
    await expect(form.getByLabel('Name', { exact: true })).toHaveValue(name);
    await expect(form.getByLabel('Phone number', { exact: true })).toHaveValue('0194 234 5678');
    await expect(form.getByLabel('Date of joining', { exact: true })).toHaveValue('2026-12-10');
    await expect(form.getByLabel('Department', { exact: true })).toHaveValue('Operations');
    await expect(form.getByLabel('Location', { exact: true })).toHaveValue('Srinagar');
    await expect(form.getByLabel('Salary (INR)', { exact: true })).toHaveValue('');
    await form.getByRole('button', { name: /^Compensation Model/ }).click();
    await page.getByRole('option', { name: 'On Roll – Second Party', exact: true }).click();
    await form.getByLabel('Salary (INR)', { exact: true }).fill('18500.50');
    const path = '/api/modules/deployed-employees';
    const save = page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === 'POST');
    await form.getByRole('button', { name: 'Save employee', exact: true }).click();
    const saved = await save;
    expect(saved.ok(), await saved.text()).toBe(true);
    const deployment = await saved.json();
    expect(deployment).toMatchObject({ employeeId: code, salary: 1850050, compensationModel: 'On Roll – Second Party' });

    await page.getByRole('textbox', { name: 'Search records' }).fill(code);
    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row.getByText('Linked to Employees', { exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Edit ' + name, exact: true }).click();
    await form.getByRole('button', { name: 'Unlink employee', exact: true }).click();
    await expect(form.getByRole('combobox', { name: 'Existing employee' })).toBeVisible();
    await expect(form.getByLabel('Salary (INR)', { exact: true })).toHaveValue('18500.5');
    const edit = page.waitForResponse(response => new URL(response.url()).pathname === path + '/' + deployment.id && response.request().method() === 'POST');
    await form.getByRole('button', { name: 'Save employee', exact: true }).click();
    const edited = await edit;
    expect(edited.ok(), await edited.text()).toBe(true);
    const unlinked = await edited.json();
    expect(unlinked).not.toHaveProperty('employeeId');
    expect(unlinked).toMatchObject({ name, salary: 1850050, compensationModel: 'On Roll – Second Party' });

    const records = await request.get('/api/employees?q=' + code, { headers });
    expect((await records.json()).items).toEqual([original]);
    const deleted = await request.post('/api/delete', { headers, data: { type: 'deployed-employees', id: deployment.id, revision: unlinked.revision } });
    expect(deleted.ok(), await deleted.text()).toBe(true);
    const profile = await request.get('/api/employees/' + code, { headers });
    expect((await profile.json()).employee).toEqual(original);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  } finally {
    await page.close();
  }
});

for (const scenario of ['retainer', 'target-retainer', 'stipend', 'daily-rate', 'per-survey'] as const) {
  const model = scenario === 'target-retainer' ? 'retainer' : scenario;
  test(`draft and issued ${scenario} offers use their own PDF wording`, async ({ request }) => {
    const auth = await request.post('http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator', {
      data: { email: 'admin@example.test', password, returnSecureToken: true },
    });
    expect(auth.ok()).toBe(true);
    const headers = { Authorization: 'Bearer ' + (await auth.json()).idToken };
    const suffix = randomUUID().slice(0, 8);
    const code = 'ENG-OFFER-' + suffix.toUpperCase();
    const name = 'Engagement Offer ' + suffix;
    const terms = offerEngagementLabels[model];

    const engagement = {
      model, amount: 150000, endsOn: model === 'stipend' ? 'date' : 'completion',
      scope: 'Collect and submit the assigned field records.', paymentSchedule: 'Within seven days of approval.',
      ...(scenario === 'retainer' ? { retainerBasis: 'fixed' } : {}),
      ...(scenario === 'target-retainer' ? { retainerBasis: 'target', monthlyTarget: 40,
        paymentCondition: 'Verified activations.', approver: 'Project manager', belowTarget: 'Half the retainer after verification.' } : {}),
      ...(model === 'stipend' ? { endDate: '2027-01-15', paymentCondition: 'On acceptance of the final handover.' } : {}),
      ...(model === 'daily-rate' ? { paymentCondition: 'An approved day on the attendance log.',
        approver: 'Field supervisor', partialDay: 'Half rate for an approved half day.' } : {}),
      ...(model === 'per-survey' ? { paymentCondition: 'A complete response checked by the reviewer.',
        approver: 'Survey reviewer', surveyCap: 50 } : {}),
    };
    const response = await request.post('/api/offers', { headers, data: {
      letterDate: '2026-12-19', engagement, employee: {
        code, name, email: suffix + '@example.test', joiningDate: '2026-12-20', department: 'Field Operations',
        title: 'Coordinator', location: 'Srinagar', manager: 'Sample Manager', project: 'Survey operations',
        compensation: { model: 'fixed', base: 0, housing: 0, allowances: 0 },
      },
    } });
    expect(response.ok(), await response.text()).toBe(true);
    const offer = await response.json();
    expect(offer.engagement).toMatchObject({ model, amount: 150000, paymentSchedule: 'Within seven days of approval.',
      ...(model === 'stipend' ? { endsOn: 'date', endDate: '2027-01-15' } : { endsOn: 'completion' }),
    });

    const pdfText = async () => {
      const response = await request.get(`/api/offers/${offer.id}/pdf`, { headers });
      expect(response.ok(), await response.text()).toBe(true);
      const loading = getDocument({ data: new Uint8Array(await response.body()), useSystemFonts: true });
      try {
        const pdf = await loading.promise;
        const pages = [];
        for (let index = 1; index <= pdf.numPages; index++) {
          const page = await pdf.getPage(index);
          pages.push((await page.getTextContent()).items.flatMap(item => 'str' in item ? [item.str] : []).join(' '));
        }
        return pages.join(' ');
      } finally {
        await loading.destroy();
      }
    };
    const list = await request.get('/api/offers?view=current&kind=salary&q=' + code, { headers });
    expect(list.ok()).toBe(true);
    expect((await list.json()).items).toEqual([]);
    const draftText = await pdfText();
    const variantTerms = {
      retainer: ['The monthly retainer covers the services agreed for this engagement.'],
      'target-retainer': ['40 verified units', 'Verified activations.', 'Project manager', 'Half the retainer after verification.'],
      stipend: ['15 January 2027', 'On acceptance of the final handover.'],
      'daily-rate': ['An approved day on the attendance log.', 'Field supervisor', 'Half rate for an approved half day.'],
      'per-survey': ['A complete response checked by the reviewer.', 'Survey reviewer', 'Survey cap: 50'],
    };
    const expectedText = [terms.title, terms.unit, '1,500', code, 'Collect and submit the assigned field records.',
      'Within seven days of approval.', ...variantTerms[scenario]];
    for (const value of expectedText) expect(draftText).toContain(value);
    expect(draftText).not.toContain('Salary Annexure');

    const issued = await request.post(`/api/offers/${offer.id}/action`, { headers, data: { action: 'approve-and-issue' } });
    expect(issued.ok(), await issued.text()).toBe(true);
    const result = await issued.json();
    const issuedText = await pdfText();
    for (const value of expectedText) expect(issuedText).toContain(value);
    const documents = await request.get(`/api/employees/${result.employee.id}/documents`, { headers });
    expect(documents.ok(), await documents.text()).toBe(true);
    expect((await documents.json()).items).toMatchObject([{ id: offer.id, engagement: { model, amount: 150000 } }]);
    const profile = await request.get(`/api/employees/${result.employee.id}`, { headers });
    expect(profile.ok(), await profile.text()).toBe(true);
    expect((await profile.json()).employee.manualEngagementPay).toEqual({
      model, amount: 150000, ...(scenario === 'target-retainer' ? { target: 40 } : {}),
    });
  });
}
