import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const password = 'LocalPreview26!';
async function signIn(page: Page, account: 'admin' | 'hr' | 'payroll', hash: string) {
  await page.goto('/' + hash);
  if (account === 'hr') await page.getByRole('tab', { name: 'HR', exact: true }).click();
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
  await signIn(page, 'admin', '#overview');
  const button = page.getByRole('button', { name: 'Download full report (ZIP)' });
  await expect(button).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), button.click()]);
  expect(download.suggestedFilename()).toMatch(/^AH-Full-Report-\d{4}-\d{2}-\d{2}\.zip$/);
  const files = unzip(readFileSync((await download.path())!));
  const names = [...files.keys()];
  expect(names[0]).toBe('00-README.txt');
  for (const part of ['Employees', 'Offer-letters', 'Projects', 'Government-projects', 'Agreements', 'Payslips', 'Experience-letters', 'TL-ASM-credentials', 'Daily-attendance',
    'Performance-tracking', 'Jio-Fiber-and-GPay-reports', 'Staff-access', 'Document-wording-history', 'Activity-log']) {
    expect(names.some(name => /^\d\d-/.test(name) && name.endsWith(part + '.csv')), part).toBe(true);
  }
  expect(names.some(name => name.includes('Government-project-agreements'))).toBe(false);   // already inside Agreements
  const readme = files.get('00-README.txt')!;
  expect(readme).toContain('Prepared by:  Portal Admin (Administrator)');
  expect(readme).toContain('Confidential');
  for (const name of names.filter(name => name.endsWith('.csv'))) expect(readme, name).toContain(name);
  const employees = rowsOf(files.get(names.find(name => name.endsWith('-Employees.csv'))!)!);
  expect(employees[0]).toContain('"Employee ID","Name","Job title"');
  expect(employees.length).toBeGreaterThan(1);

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
  for (const forbidden of ['Payslips', 'Staff-access', 'Activity-log', 'credentials', 'Document-wording']) expect(hrNames, forbidden).not.toContain(forbidden);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out', exact: true }).click();
  await signIn(page, 'payroll', '#overview');
  const [payrollZip] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name: 'Download full report (ZIP)' }).click()]);
  const payrollNames = [...unzip(readFileSync((await payrollZip.path())!)).keys()].filter(name => name.endsWith('.csv'));
  expect(payrollNames).toHaveLength(1);
  expect(payrollNames[0]).toContain('Payslips');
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
    ['Performance-tracking', '/modules/performance'], ['Jio-Fiber-and-GPay-reports', '/modules/reports'], ['Government-projects', '/modules/government'], ['Staff-access', '/staff-access']];
  for (const [part, path] of counts) expect(csv(part), part).toHaveLength((await all(path)).length);
  expect(csv('Government-projects')[0] ? Object.keys(csv('Government-projects')[0]!) : []).not.toContain('Code');

  // A column that is empty on every row would be clutter: the always-present fields must carry data.
  for (const [part, column] of [['Employees', 'Name'], ['Offer-letters', 'Employee'], ['Payslips', 'Net pay (INR)'], ['Daily-attendance', 'Date'], ['Projects', 'Project']] as const) {
    expect(csv(part).every(row => row[column] !== ''), `${part}: ${column}`).toBe(true);
  }
});
