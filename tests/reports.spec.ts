import { readFileSync } from 'node:fs';
import { reportActivities } from '../shared/modules';
import { expect, test, type Page } from '@playwright/test';

const password = 'LocalPreview26!';
async function signIn(page: Page, account: 'admin' | 'hr', hash: string) {
  await page.goto('/' + hash);
  await page.getByRole('tab', { name: account === 'hr' ? 'HR' : 'Admin', exact: true }).click();
  await page.getByLabel('Work email').fill(account + '@example.test');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
}

/** Reads a ZIP made by the portal: every file name with its text. */
function unzip(bytes: Buffer) {
  const end = bytes.length - 22;
  expect(bytes.readUInt32LE(end)).toBe(0x06054b50);
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  const files = new Map<string, string>();
  for (let n = 0; n < count; n++) {
    const size = bytes.readUInt32LE(at + 24), nameLength = bytes.readUInt16LE(at + 28), local = bytes.readUInt32LE(at + 42);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    files.set(name, bytes.subarray(start, start + size).toString('utf8'));
    at += 46 + nameLength;
  }
  return files;
}
const rowsOf = (csv: string) => csv.replace(/^﻿/, '').trim().split('\r\n');

test('every page has a clean CSV download', async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, 'admin', '#overview');
  const pages: [string, RegExp, string][] = [
    ['#employees', /^AH-Employees-\d{4}-\d{2}-\d{2}\.csv$/, '"Employee ID","Name"'],
    ['#offers', /^AH-Offer-letters-/, '"Employee ID","Employee"'],
    ['#projects', /^AH-Projects-/, '"Code","Project"'],
    ['#government?records=1', /^AH-Government-projects-/, '"Project","Client"'],
    ['#government', /^AH-Government-project-agreements-/, '"Employee ID","Employee"'],
    ['#agreements', /^AH-Agreements-/, '"Employee ID","Employee"'],
    ['#payslips', /^AH-Payslips-/, '"Employee ID","Employee","Pay period"'],
    ['#experience', /^AH-Experience-letters-/, '"Employee ID","Employee"'],
    ['#field-survey', /^AH-Field-Election-Survey-Letters-/, '"Employee ID","Employee","Reference"'],
    ['#political-survey-telecaller', /^AH-Political-Survey-Telecaller-Letters-/, '"Employee ID","Employee","Reference"'],
    ['#leave-requests', /^AH-Leave-requests-/, '"Employee ID","Employee","Leave date"'],
    ['#profile-corrections', /^AH-Profile-corrections-/, '"Employee ID","Employee","Status"'],
    ['#credentials', /^AH-TL-ASM-credentials-/, '"Name","Role"'],
    ['#attendance', /^AH-Daily-attendance-/, '"Date","Employee ID"'],
    ['#performance', /^AH-Performance-tracking-/, '"Period","Employee ID"'],
    ['#staff-access', /^AH-Staff-access-/, '"Name","Email"'],
    ['#templates', /^AH-Document-wording-history-/, '"Document","Version"'],
    ['#audit', /^AH-Activity-log-/, '"When","Who"'],
  ];
  for (const [hash, name, header] of pages) {
    await page.goto('/' + hash);
    await page.reload();   // a fresh page each time, so the button we click belongs to this page
    if (hash === '#employees') await page.getByText('CSV tools', { exact: true }).click();
    const button = page.getByRole('button', { name: /^(Download CSV|Export CSV|Download history \(CSV\))$/ }).first();
    await expect(button, hash).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 45_000 }), button.click()]);
    expect(download.suggestedFilename(), hash).toMatch(name);
    const text = readFileSync((await download.path())!, 'utf8');
    expect(text.charCodeAt(0), hash).toBe(0xfeff);
    expect(rowsOf(text)[0], hash).toContain(header);
    expect(text.includes('\r\n'), hash).toBe(true);
  }
});

test('the full report is one ZIP with a CSV per page, and the Activity log records who took it', async ({ page, request }) => {
  await page.route('**/api/modules/deployed-employees', route => route.fulfill({ json: { items: [{
    name: 'Sample Deployment', phone: '0194-2345678', joiningDate: '2026-12-10', department: 'Operations',
    location: 'Srinagar', compensationModel: 'On Roll – Second Party', salary: 2_475_025,
  }], next: null } }));
  await signIn(page, 'admin', '#overview');
  const button = page.getByRole('button', { name: 'Download full report (ZIP)' });
  await expect(button).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), button.click()]);
  expect(download.suggestedFilename()).toMatch(/^AH-Full-Report-\d{4}-\d{2}-\d{2}\.zip$/);
  const files = unzip(readFileSync((await download.path())!));
  const names = [...files.keys()];
  expect(names[0]).toBe('00-README.txt');
  for (const part of ['Employees', 'Deployed-Employees', 'Offer-letters', 'Projects', 'Government-projects', 'Agreements', 'Payslips', 'Experience-letters', 'TL-ASM-credentials', 'Daily-attendance',
    'Performance-tracking', 'Jio-Fiber-and-GPay-reports', 'Field-Election-Survey-Letters', 'Political-Survey-Telecaller-Letters',
    'Leave-requests', 'Profile-corrections', 'Staff-access', 'Document-wording-history', 'Activity-log']) {
    expect(names.some(name => /^\d\d-/.test(name) && name.endsWith(part + '.csv')), part).toBe(true);
  }
  expect(names.some(name => name.includes('Government-project-agreements'))).toBe(false);   // already inside Agreements
  const readme = files.get('00-README.txt')!;
  expect(readme).toContain('Prepared by:  Portal Admin (Administrator)');
  expect(readme).toContain('Confidential');
  for (const name of names.filter(name => name.endsWith('.csv'))) expect(readme, name).toContain(name);
  const employees = rowsOf(files.get(names.find(name => /^\d\d-Employees\.csv$/.test(name))!)!);
  expect(employees[0]).toContain('"Employee ID","Name","Job title"');
  expect(employees.length).toBeGreaterThan(1);
  const deployed = table(files.get(names.find(name => name.endsWith('-Deployed-Employees.csv'))!)!);
  expect(deployed).toEqual([{
    Name: 'Sample Deployment', 'Phone number': '0194-2345678', 'Date of joining': '2026-12-10',
    Department: 'Operations', Location: 'Srinagar', 'Compensation Model': 'On Roll – Second Party', 'Salary (INR)': '24750.25',
  }]);

  const token = await (await request.post('http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator',
    { data: { email: 'admin@example.test', password, returnSecureToken: true } })).json();
  const log = await (await request.get('/api/system/audit', { headers: { Authorization: 'Bearer ' + token.idToken } })).json() as { items: { action: string; recordId: string; detail?: string }[] };
  const entry = log.items.find(item => item.action === 'export-report' && item.recordId === 'full-report');
  expect(entry?.detail).toMatch(/rows in \d+ files/);
});

test('people only get the reports their role may see', async ({ page }) => {
  await signIn(page, 'hr', '#overview');
  const [hrZip] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name: 'Download full report (ZIP)' }).click()]);
  const hrNames = [...unzip(readFileSync((await hrZip.path())!)).keys()].join(' ');
  expect(hrNames).toContain('Employees');
  expect(hrNames).toContain('Political-Survey-Telecaller-Letters');
  expect(hrNames).toContain('Field-Election-Survey-Letters');
  for (const forbidden of ['Deployed-Employees', 'Payslips', 'Staff-access', 'Activity-log', 'credentials', 'Document-wording', 'Leave-requests', 'Profile-corrections']) expect(hrNames, forbidden).not.toContain(forbidden);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out', exact: true }).click();
  const deploymentRequests: string[] = [];
  await page.route('**/api/session', async route => {
    const response = await route.fetch();
    const session = await response.json();
    await route.fulfill({ response, json: { ...session, heldSections: ['deployed-employees'] } });
  });
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/modules/deployed-employees') deploymentRequests.push(request.url());
  });
  await signIn(page, 'admin', '#overview');
  const [adminZip] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name: 'Download full report (ZIP)' }).click()]);
  const adminNames = [...unzip(readFileSync((await adminZip.path())!)).keys()].join(' ');
  for (const included of ['Employees', 'Payslips', 'Staff-access', 'Activity-log']) expect(adminNames, included).toContain(included);
  expect(adminNames).not.toContain('Deployed-Employees');
  expect(deploymentRequests).toEqual([]);
});

/** Reads a CSV into objects keyed by column name. */
function table(csv: string) {
  const rows: string[][] = [];
  let row: string[] = [], value = '', quoted = false;
  const text = csv.replace(/^\uFEFF/, '');
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (quoted) { if (char === '"' && text[at + 1] === '"') { value += '"'; at++; } else if (char === '"') quoted = false; else value += char; }
    else if (char === '"') quoted = true;
    else if (char === ',') { row.push(value); value = ''; }
    else if (char === '\n' || char === '\r') { if (char === '\r' && text[at + 1] === '\n') at++; row.push(value); value = ''; rows.push(row); row = []; }
    else value += char;
  }
  const [head = [], ...body] = rows.filter(item => item.length > 1);
  return body.map(cells => Object.fromEntries(head.map((name, index) => [name, cells[index] ?? ''])));
}

test('operational CSVs follow the selected day, seven-day range, and calendar month', async ({ page }) => {
  const [fiber, gpay] = reportActivities;
  const entry = (id: string, date: string, completed: number, activity: typeof reportActivities[number] = fiber, teamRole?: string) => ({
    id, module: 'reports', title: 'Sample Agent', createdAt: date + 'T09:00:00Z',
    state: 'submitted', reportEmployeeCode: 'QA-CSV', projectTitle: 'Sample Project',
    input: { date, projectId: 'sample-project', employeeId: 'QA-CSV', activity, completed, teamRole, notes: '' },
  });
  await page.route('**/api/modules/reports', route => route.fulfill({ json: { items: [
    entry('early', '2028-02-22', 13), entry('week-start', '2028-02-23', 2),
    entry('leap-one', '2028-02-29', 7), entry('leap-two', '2028-02-29', 3),
    entry('next-month', '2028-03-01', 11),
    {
      ...entry('project', '2028-03-02', 6), reportEmployeeCode: undefined,
      input: { date: '2028-03-02', projectId: 'sample-project', activity: fiber, completed: 6, notes: '' },
    },
    entry('fsc', '2028-02-29', 4, gpay, 'FSC'),
    entry('tl', '2028-02-29', 8, gpay, 'TL'),
  ], next: null } }));
  await signIn(page, 'hr', '#reports');
  await page.setViewportSize({ width: 390, height: 844 });
  const periods = page.getByRole('group', { name: 'Report period' });

  async function csv(period: string, file: string) {
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: period + ' CSV', exact: true }).click();
    const result = await downloaded;
    expect(result.suggestedFilename()).toBe(file);
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const titleId of ['period-report-title', 'reports-log-title']) {
      const cells = page.locator(`section[aria-labelledby="${titleId}"] .report-number`);
      await expect(cells.first()).toBeVisible();
      expect(await cells.evaluateAll(items => items.every(cell => getComputedStyle(cell).textAlign === 'center'))).toBe(true);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const contents = readFileSync((await result.path())!, 'utf8');
    expect(contents.startsWith('\uFEFF')).toBe(true);
    expect(contents.endsWith('\r\n')).toBe(true);
    return table(contents);
  }

  const context = (period: string, from: string, to: string, subject = 'Jio Fiber / AirFiber Activation') => ({
    'Report Title': `A&H Solutions | ${period} ${subject} Report`, 'Period Start': from, 'Period End': to,
  });

  await expect(periods.getByRole('button', { name: 'Daily', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Report date', { exact: true }).fill('2028-02-29');
  const summary = page.getByRole('region', { name: 'Daily Employee Report' });
  await expect(summary.locator('thead th')).toHaveText(['Employee', 'Days Logged', 'Entries Recorded', 'Daily Activations']);
  await expect(summary.locator('tbody td[data-label="Entries Recorded"]')).toHaveText('2');
  let rows = await csv('Daily', 'jio-fiber-2028-02-29.csv');
  expect(rows).toEqual([
    { ...context('Daily', '2028-02-29', '2028-02-29'), 'Row Type': 'Employee', 'Employee ID': 'QA-CSV',
      'Employee / Project Name': 'Sample Agent', 'Entries Recorded': '2', 'Days Logged': '1', 'Daily Activations': '10' },
    { ...context('Daily', '2028-02-29', '2028-02-29'), 'Row Type': 'Team Total', 'Employee ID': '',
      'Employee / Project Name': 'Daily Team Total', 'Entries Recorded': '2', 'Days Logged': '1', 'Daily Activations': '10' },
  ]);

  await periods.getByRole('button', { name: 'Weekly', exact: true }).click();
  await page.getByLabel('Week Ending', { exact: true }).fill('2028-02-29');
  rows = await csv('Weekly', 'jio-fiber-week-ending-2028-02-29.csv');
  expect(rows[0]).toMatchObject({ ...context('Weekly', '2028-02-23', '2028-02-29'), 'Days Logged': '2', 'Entries Recorded': '3', 'Weekly Activations': '12' });
  expect(rows[1]).toMatchObject({ 'Row Type': 'Team Total', 'Entries Recorded': '3', 'Weekly Activations': '12' });

  await periods.getByRole('button', { name: 'Monthly', exact: true }).click();
  await page.getByLabel('Report month', { exact: true }).fill('2028-02');
  rows = await csv('Monthly', 'jio-fiber-2028-02.csv');
  expect(rows[0]).toMatchObject({ ...context('Monthly', '2028-02-01', '2028-02-29'), 'Days Logged': '3', 'Entries Recorded': '4', 'Monthly Activations': '25' });
  expect(rows[1]).toMatchObject({ 'Row Type': 'Team Total', 'Days Logged': '3', 'Entries Recorded': '4', 'Monthly Activations': '25' });
  await page.getByLabel('Report month', { exact: true }).fill('2028-03');
  rows = await csv('Monthly', 'jio-fiber-2028-03.csv');
  expect(rows[1]).toMatchObject({ ...context('Monthly', '2028-03-01', '2028-03-31'), 'Row Type': 'Project',
    'Employee ID': '', 'Employee / Project Name': 'Sample Project', 'Monthly Activations': '6' });
  expect(rows[2]).toMatchObject({ 'Row Type': 'Team Total', 'Monthly Activations': '17' });
  await page.getByLabel('Report month', { exact: true }).fill('2028-01');
  await expect(page.getByRole('button', { name: 'Monthly CSV', exact: true })).toBeDisabled();

  await page.getByRole('button', { name: 'Google Pay Revisit', exact: true }).click();
  await page.getByRole('group', { name: 'Filter by role' }).getByRole('button', { name: 'FSC', exact: true }).click();
  await expect(periods.getByRole('button', { name: 'Daily', exact: true })).toHaveAttribute('aria-pressed', 'true');
  rows = await csv('Daily', 'google-pay-revisit-2028-02-29.csv');
  expect(rows).toEqual([
    { ...context('Daily', '2028-02-29', '2028-02-29', 'Google Pay Revisit'), 'Row Type': 'Employee', 'Employee ID': 'QA-CSV',
      'Team Member / Project Name': 'Sample Agent', 'Team Role': 'FSC', 'Entries Recorded': '1', 'Days Logged': '1', 'Daily Visits': '4' },
    { ...context('Daily', '2028-02-29', '2028-02-29', 'Google Pay Revisit'), 'Row Type': 'Team Total', 'Employee ID': '',
      'Team Member / Project Name': 'Daily Team Total', 'Team Role': '', 'Entries Recorded': '1', 'Days Logged': '1', 'Daily Visits': '4' },
  ]);
});

test('the report files match the portal data exactly, with the money adding up', async ({ page, request }) => {
  test.setTimeout(120_000);
  await signIn(page, 'admin', '#overview');
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.getByRole('button', { name: 'Download full report (ZIP)' }).click()]);
  const files = unzip(readFileSync((await download.path())!));
  const csv = (part: string) => table(files.get([...files.keys()].find(name => name.endsWith(`-${part}.csv`))!)!);

  const token = (await (await request.post('http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator',
    { data: { email: 'admin@example.test', password, returnSecureToken: true } })).json()).idToken;
  const headers = { Authorization: 'Bearer ' + token };
  async function all<T>(path: string) {
    const items: T[] = []; let cursor: string | null = null;
    do {
      const result = await (await request.get('/api' + path + (cursor ? (path.includes('?') ? '&' : '?') + 'cursor=' + encodeURIComponent(cursor) : ''), { headers })).json() as { items: T[]; next: string | null };
      items.push(...result.items); cursor = result.next;
    } while (cursor);
    return items;
  }
  const inr = (paise: number) => (paise / 100).toFixed(2);
  type Pay = { model: 'fixed' | 'target'; base: number; housing: number; allowances: number; incentive: number };

  const employees = await all<{ code: string; name: string; status: string; joiningDate: string; compensation: Pay; projectId?: string }>('/employees');
  const employeeRows = csv('Employees');
  expect(employeeRows).toHaveLength(employees.length);
  employees.forEach((employee, index) => {
    expect(employeeRows[index]).toMatchObject({ 'Employee ID': employee.code, Name: employee.name, Status: employee.status, 'Joining date': employee.joiningDate, 'Base salary per month (INR)': inr(employee.compensation.base) });
  });

  const offers = await all<{ employee: { code: string; manager: string; compensation: Pay }; letterDate: string }>('/offers');
  const offerRows = csv('Offer-letters');
  expect(offerRows).toHaveLength(offers.length);
  offers.forEach((offer, index) => {
    const pay = offer.employee.compensation;
    expect(offerRows[index]).toMatchObject({ 'Employee ID': offer.employee.code, Manager: offer.employee.manager, 'Letter date': offer.letterDate,
      'Monthly fixed pay (INR)': inr(pay.model === 'fixed' ? pay.base + pay.housing + pay.allowances : pay.base), 'Monthly incentive (INR)': inr(pay.model === 'target' ? pay.incentive : 0) });
  });

  const payslips = await all<{ input: { period: string; workDays: number; presentHalfDays: number }; payroll: { gross: number; incentive: number; deductions: number; net: number } }>('/modules/payslips');
  const payslipRows = csv('Payslips');
  expect(payslipRows).toHaveLength(payslips.length);
  payslips.forEach((payslip, index) => {
    const row = payslipRows[index]!;
    expect(row).toMatchObject({ 'Pay period': payslip.input.period, 'Net pay (INR)': inr(payslip.payroll.net), 'Gross (INR)': inr(payslip.payroll.gross) });
    expect(Number(row['Days present'])).toBe(payslip.input.presentHalfDays / 2);
    // Gross plus incentive minus all deductions is the net pay, to the paisa.
    const shown = (name: string) => Math.round(Number(row[name]) * 100);
    expect(Math.max(0, shown('Gross (INR)') + shown('Incentive (INR)') - shown('Target deduction (INR)') - shown('Attendance deduction (INR)') - shown('Other deductions (INR)'))).toBe(shown('Net pay (INR)'));
  });

  const projects = [...await all<{ title: string; id: string; state: string }>('/modules/projects'), ...await all<{ title: string; id: string; state: string }>('/modules/projects?states=inactive')];
  const projectRows = csv('Projects');
  expect(projectRows).toHaveLength(projects.length);
  projects.forEach((project, index) => {
    expect(projectRows[index]).toMatchObject({ Project: project.title, Status: project.state === 'inactive' ? 'Archived' : 'Active',
      'Employees assigned': String(employees.filter(employee => employee.projectId === project.id).length) });
  });

  const counts: [string, string][] = [['Agreements', '/modules/agreements'], ['Experience-letters', '/modules/experience'], ['TL-ASM-credentials', '/modules/credentials'], ['Daily-attendance', '/modules/attendance'],
    ['Performance-tracking', '/modules/performance'], ['Jio-Fiber-and-GPay-reports', '/modules/reports'],
    ['Field-Election-Survey-Letters', '/modules/field-survey'], ['Political-Survey-Telecaller-Letters', '/modules/political-survey-telecaller'],
    ['Leave-requests', '/leave-requests'], ['Profile-corrections', '/profile-corrections'], ['Government-projects', '/modules/government'], ['Staff-access', '/staff-access']];
  for (const [part, path] of counts) expect(csv(part), part).toHaveLength((await all(path)).length);
  expect(csv('Government-projects')[0] ? Object.keys(csv('Government-projects')[0]!) : []).not.toContain('Code');

  // A column that is empty on every row would be clutter: the always-present fields must carry data.
  for (const [part, column] of [['Employees', 'Name'], ['Offer-letters', 'Employee'], ['Payslips', 'Net pay (INR)'], ['Daily-attendance', 'Date'], ['Projects', 'Project']] as const) {
    expect(csv(part).every(row => row[column] !== ''), `${part}: ${column}`).toBe(true);
  }
});

test('survey letter CSVs and the ZIP preserve saved references and exact amounts', async ({ page, request }) => {
  const auth = await request.post('http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator', {
    data: { email: 'admin@example.test', password, returnSecureToken: true },
  });
  expect(auth.ok()).toBe(true);
  const headers = { Authorization: 'Bearer ' + (await auth.json()).idToken };
  const common = {
    title: 'CSV QA, Test Applicant', date: '2026-12-15', startDate: '2026-12-10',
    phone: '', email: '', address: '', stipend: 1234567,
  };
  const fixtures = [
    { module: 'field-survey', file: 'Field-Election-Survey-Letters', salary: 'Salary / stipend (INR)',
      input: { ...common, reference: 'AHS/FS/CSV-' + Date.now(), position: 'Field Enumerator', joiningDate: '2026-12-10', area: 'Srinagar', paymentBasis: 'Fixed Stipend' } },
    { module: 'political-survey-telecaller', file: 'Political-Survey-Telecaller-Letters', salary: 'Fixed monthly salary (INR)',
      input: { ...common, reference: 'AHS/PST/CSV-' + Date.now(), position: 'Political Survey Telecaller' } },
  ];
  const records: { module: string; id: string }[] = [];
  const direct = new Map<string, string>();
  try {
    await signIn(page, 'admin', '#overview');
    for (const fixture of fixtures) {
      const response = await request.post('/api/modules/' + fixture.module, { headers, data: fixture.input });
      expect(response.status(), await response.text()).toBe(201);
      records.push({ module: fixture.module, id: (await response.json()).id });
      await page.goto('/#' + fixture.module);
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV', exact: true }).click()]);
      const csv = readFileSync((await download.path())!, 'utf8');
      direct.set(fixture.file, csv);
      expect(table(csv).find(row => row.Reference === fixture.input.reference)).toMatchObject({
        Employee: common.title, Designation: fixture.input.position, [fixture.salary]: '12345.67', Status: 'Draft',
      });
    }
    await page.goto('/#overview');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download full report (ZIP)' }).click()]);
    const files = unzip(readFileSync((await download.path())!));
    for (const [file, csv] of direct) {
      const name = [...files.keys()].find(name => name.endsWith('-' + file + '.csv'));
      expect(files.get(name!)).toBe(csv);
    }
  } finally {
    for (const record of records) {
      const response = await request.post('/api/delete', { headers, data: { type: record.module, id: record.id } });
      expect(response.ok(), await response.text()).toBe(true);
    }
  }
});
