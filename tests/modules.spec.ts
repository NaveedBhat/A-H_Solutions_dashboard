import { createHash, randomUUID } from 'node:crypto';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { pendingSurveyReference } from '../shared/fieldSurvey';
import { agreementParticulars, allGovernmentProjectsId, jioFiberRetainerRole, type ModuleKey, type ModuleRecord } from '../shared/modules';

const emulator = 'http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1';
const authUrl = (action: string) => emulator + '/accounts:' + action + '?key=local-emulator';
const project = 'demo-ah-portal';
const samplePassword = 'LocalPreview26!';

async function login(request: APIRequestContext, email: string) {
  const response = await request.post(authUrl('signInWithPassword'), { data: { email, password: samplePassword, returnSecureToken: true } });
  expect(response.ok()).toBe(true);
  const { idToken } = await response.json();
  return { Authorization: 'Bearer ' + idToken };
}

test('nine registers save records, enforce project scope and retrieve issued PDFs', async ({ request, page }) => {
  const admin = await login(request, 'admin@example.test');
  const hr = await login(request, 'hr@example.test');
  const field = await login(request, 'field@example.test');
  const suffix = randomUUID().slice(0, 8);
  const period = String(2070 + parseInt(suffix.slice(0, 5), 16) % 7000) + '-11';
  const projectFields = { title: 'Merchant pilot ' + suffix, client: 'Sample client', territory: 'Srinagar', manager: 'Sample manager', startsOn: '2026-11-01', endsOn: '2027-01-31', stage: 'Active', notes: '' };
  async function add(module: ModuleKey, fields: object, headers = admin): Promise<ModuleRecord> {
    const response = await request.post('/api/modules/' + module, { data: fields, headers });
    expect(response.status(), await response.text()).toBe(201);
    return response.json();
  }
  async function action(module: ModuleKey, record: ModuleRecord, name: string, fields: object = {}, headers = admin): Promise<ModuleRecord> {
    const response = await request.post(`/api/modules/${module}/${record.id}/action`, { data: { action: name, ...fields }, headers });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  }

  const standard = await add('projects', projectFields);
  const gov = await add('government', { ...projectFields, title: 'MSME program ' + suffix });
  const employeeId = 'TEST-' + suffix.toUpperCase();
  const employee = await request.post('/api/employees', { headers: admin, data: {
    code: employeeId, name: 'Sample ' + suffix, title: 'Operations Associate', department: 'Operations',
    manager: 'Sample manager', location: 'Srinagar', project: 'Unassigned', joiningDate: '2026-11-01',
    status: 'Active', compensation: { model: 'fixed', base: 2400000, housing: 600000, allowances: 100000 },
  } });
  expect(employee.status()).toBe(201);
  expect((await request.post(`/api/modules/projects/${standard.id}/assign`, { headers: admin, data: { employeeId } })).ok()).toBe(true);

  await page.goto('/#projects');
  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(samplePassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  const profile = await request.get('/api/employees/' + employeeId, { headers: admin });
  const { employee: current, assignments } = await profile.json();
  expect(assignments.map((item: { projectId: string }) => item.projectId)).toEqual([standard.id]);
  const changedProfile = await request.post('/api/employees/' + employeeId, { headers: hr, data: { ...current, title: 'Senior Operations Associate' } });
  expect(changedProfile.ok(), await changedProfile.text()).toBe(true);
  expect((await request.post('/api/employees/' + employeeId, { headers: hr, data: current })).status()).toBe(409);
  expect((await request.get('/api/employees/' + employeeId, { headers: field })).status()).toBe(403);
  for (const operation of ['invite', 'disable']) {
    expect((await request.post('/api/employee-access/' + employeeId, { headers: hr, data: { action: operation } })).status()).toBe(403);
  }
  const unassigned = await request.get('/api/modules/projects', { headers: field });
  expect(unassigned.ok()).toBe(true);
  expect((await unassigned.json()).items).toEqual([]);
  const milestone = await action('government', gov, 'save-milestone', { fields: { title: 'District launch', dueOn: '2026-12-01', status: 'Planned' } });
  expect(milestone.milestones?.[0].title).toBe('District launch');
  const updateMilestone = await action('government', gov, 'save-milestone', { fields: { ...milestone.milestones?.[0], status: 'Completed' } });
  expect(updateMilestone.milestones?.[0].status).toBe('Completed');

  const attendance = await add('attendance', { employeeId, projectId: standard.id, date: period + '-13', attendance: 'Absent', notes: '' }, hr);
  await action('attendance', attendance, 'request-correction', {
    fields: { ...attendance.input, attendance: 'Present', notes: 'Supervisor verified arrival.' },
  }, hr);
  expect((await action('attendance', attendance, 'accept')).input).toMatchObject({ attendance: 'Present' });
  const perf = await add('performance', { employeeId, projectId: standard.id, period: '2026-11', target: 20, completed: 17, notes: '' });
  const deniedRemoval = await request.post(`/api/modules/performance/${perf.id}/action`, {
    headers: hr, data: { action: 'remove-performance', fields: { updatedAt: perf.updatedAt } },
  });
  expect(deniedRemoval.status()).toBe(403);
  expect((await action('performance', perf, 'accept')).state).toBe('accepted');
  const reportFields = { projectId: standard.id, date: '2026-11-13', activity: 'GPay merchant revisits', completed: 17, notes: '' };
  async function pendingFiberCount() {
    const response = await request.get('/api/oversight', { headers: admin });
    expect(response.ok(), await response.text()).toBe(true);
    const queues = await response.json() as { module: string; count: number }[];
    const queue = queues.find(queue => queue.module === 'reports');
    expect(queue).toBeDefined();
    return queue!.count;
  }
  const beforeReports = await pendingFiberCount();
  const report = await add('reports', reportFields);
  expect(await pendingFiberCount()).toBe(beforeReports);
  const fiberReport = await add('reports', { ...reportFields, activity: 'JioFiber activations' });
  expect(await pendingFiberCount()).toBe(beforeReports + 1);
  expect((await action('reports', fiberReport, 'accept')).state).toBe('accepted');
  expect((await action('reports', report, 'accept')).state).toBe('accepted');
  expect((await request.post('/api/modules/reports', { headers: field, data: reportFields })).status()).toBe(403);

  const email = `field-${suffix}@example.test`;
  const account = await add('credentials', { title: 'Sample field leader', email, position: 'Team Leader', projectId: standard.id });
  const reset = await request.post(authUrl('sendOobCode'), { data: { email, requestType: 'PASSWORD_RESET' } });
  expect(reset.ok(), await reset.text()).toBe(true);
  const codes = await request.get(`http://127.0.0.1:9191/emulator/v1/projects/${project}/oobCodes`);
  const { oobCodes } = await codes.json() as { oobCodes: { email: string; oobCode: string }[] };
  const oobCode = oobCodes.find(code => code.email === email)?.oobCode;
  expect(oobCode).toBeTruthy();
  const changed = await request.post(authUrl('resetPassword'), { data: { oobCode, newPassword: samplePassword } });
  expect(changed.ok(), await changed.text()).toBe(true);
  const assigned = await login(request, email);
  const scopedAttendance = await request.get('/api/modules/attendance', { headers: assigned });
  expect(scopedAttendance.ok()).toBe(true);
  expect((await scopedAttendance.json()).items).toEqual([expect.objectContaining({ id: attendance.id })]);
  for (const restricted of ['payslips', 'agreements']) {
    expect((await request.get('/api/modules/' + restricted, { headers: assigned })).status()).toBe(403);
  }
  const scoped = await request.get('/api/modules/projects', { headers: assigned });
  expect(scoped.ok()).toBe(true);
  expect((await scoped.json()).items.map((item: ModuleRecord) => item.id)).toEqual([standard.id]);
  const fieldOptions = await request.get('/api/modules/projects/options', { headers: assigned });
  expect(fieldOptions.ok()).toBe(true);
  expect((await fieldOptions.json()).projects.map((item: { id: string }) => item.id)).toEqual([standard.id]);
  expect((await request.post('/api/modules/reports', { headers: assigned, data: reportFields })).status()).toBe(403);
  expect((await request.post('/api/modules/reports', { headers: assigned, data: { ...reportFields, projectId: gov.id } })).status()).toBe(403);
  await action('credentials', account, 'deactivate');
  expect((await request.get('/api/modules/reports', { headers: assigned })).status()).toBe(401);
  await action('credentials', account, 'restore');
  const revokedFromStaffAccess = await request.post(`/api/staff-access/${account.accountUid}`, { headers: admin, data: {
    previous: { role: 'field', active: true }, role: 'field', active: false,
  } });
  expect(revokedFromStaffAccess.ok(), await revokedFromStaffAccess.text()).toBe(true);
  expect((await request.get('/api/modules/reports', { headers: assigned })).status()).toBe(401);
  const credentials = await request.get('/api/modules/credentials?states=inactive', { headers: admin });
  expect(credentials.ok()).toBe(true);
  expect((await credentials.json()).items).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: account.id, state: 'inactive' }),
  ]));
  await action('credentials', account, 'restore');

  const agreement = await add('agreements', { employeeId, projectId: gov.id, date: '2026-11-13', position: 'Operation Head (Government Projects)', monthlyBase: 0, profitShare: 0,
    fallback: 0, baseline: 10000000, multiplier: 2, privateRate: 5000, governmentRate: 15000, recruitmentScope: 'both' }, hr);
  const editedAgreement = await request.post(`/api/modules/agreements/${agreement.id}/edit`, {
    headers: hr, data: { updatedAt: agreement.updatedAt, fields: { ...agreement.input, monthlyBase: 100000 } },
  });
  expect(editedAgreement.ok(), await editedAgreement.text()).toBe(true);
  expect((await request.post('/api/delete', { headers: hr, data: { type: 'agreements', id: agreement.id } })).status()).toBe(403);
  expect((await request.post(`/api/modules/agreements/${agreement.id}/revision`, {
    headers: hr, data: { action: 'discard', reason: 'Permission test' },
  })).status()).toBe(403);
  const payslip = await add('payslips', { employeeId, period, workDays: 26, presentHalfDays: 0, achieved: 10000, deductions: 0, notes: '', attendanceSource: 'approved' });
  expect(payslip.payroll?.net).toBe(119231);
  expect(payslip.attendanceIds).toEqual([attendance.id]);
  expect((await request.get('/api/modules/payslips', { headers: hr })).status()).toBe(403);
  const experience = await add('experience', { employeeId, date: '2026-11-30', endDate: '2026-11-29', notes: 'Sample certificate.' });

  for (const record of [agreement, payslip, experience]) {
    if (record.module === 'agreements') {
      await action(record.module, record, 'submit', {}, hr);
      expect((await request.post(`/api/modules/agreements/${record.id}/action`, { headers: hr, data: { action: 'approve-and-issue' } })).status()).toBe(409);
      const stillInReview = await request.get(`/api/modules/agreements/${record.id}/record`, { headers: hr });
      expect(await stillInReview.json()).toMatchObject({ state: 'review' });
    }
    if (record.module === 'payslips') {
      expect((await action(record.module, record, 'approve')).state).toBe('approved');
      expect((await request.post(`/api/modules/payslips/${record.id}/action`, { headers: admin, data: { action: 'issue' } })).status()).toBe(409);
      await page.getByRole('link', { name: 'Payslips', exact: true }).click();
      await page.getByLabel('Payroll period month').fill(period);
      await page.getByRole('button', { name: 'Lock payroll period', exact: true }).click();
      await expect(page.getByText('Locked', { exact: true })).toBeVisible();
      const lockedRun = await request.get('/api/payroll-runs/' + period, { headers: admin });
      expect((await lockedRun.json()).state).toBe('locked');
    }
    const issuanceAction = record.module === 'payslips' ? 'issue' : 'approve-and-issue';
    const issued = await action(record.module, record, issuanceAction);
    expect(issued.state).toBe('issued');
    expect(issued.reviewedBy).toBe(issued.issuedBy);
    const pdf = await request.get(`/api/modules/${record.module}/${record.id}/pdf`, { headers: admin });
    expect(pdf.ok()).toBe(true);
    const bytes = await pdf.body();
    expect(bytes.toString('ascii', 0, 4)).toBe('%PDF');
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(issued.checksum);
    expect((await action(record.module, record, 'issue')).checksum).toBe(issued.checksum);
  }
  const previewDraft = await add('agreements', { ...agreement.input, projectId: allGovernmentProjectsId });
  try {
    await page.goto('/#government');
    const agreementRow = page.locator(`[data-record-id="${previewDraft.id}"]`);
    const preview = agreementRow.getByRole('button', { name: 'Preview PDF for ' + previewDraft.title, exact: true });
    await expect(agreementRow.getByRole('button', { name: 'View', exact: true })).toBeVisible();
    await expect(preview).toHaveAttribute('aria-haspopup', 'dialog');
    await preview.press('Enter');
    const agreementViewer = page.getByRole('dialog', { name: /Agreements/ });
    const pages = agreementViewer.getByRole('region', { name: 'PDF pages' });
    await expect(pages.getByText('Page 2 of 2')).toBeAttached();
    await pages.focus();
    await pages.press('End');
    await expect(pages.getByText('Page 2 of 2')).toBeInViewport();
    await agreementViewer.getByRole('button', { name: 'Close document' }).click();
  } finally {
    const discarded = await request.post('/api/delete', { headers: admin, data: {
      type: 'agreements', id: previewDraft.id, discardDraft: true,
    } });
    expect(discarded.ok(), await discarded.text()).toBe(true);
  }

  const payroll = await login(request, 'payroll@example.test');
  const privilegedRoutes = ['/api/staff-access', '/api/staff-access/projects', '/api/system/backup',
    '/api/system/audit', '/api/brand/signature', '/api/templates', '/api/office-hours',
    '/api/leave-requests', '/api/profile-corrections', '/api/modules/attendance/monthly?month=2026-11'];
  for (const headers of [hr, field, payroll]) {
    for (const route of privilegedRoutes) expect((await request.get(route, { headers })).status(), route).toBe(403);
  }
  for (const headers of [field, payroll]) {
    expect((await request.get(`/api/modules/agreements/${agreement.id}/pdf`, { headers })).status()).toBe(403);
    expect((await request.get('/api/offers', { headers })).status()).toBe(403);
    expect((await request.get('/api/employees', { headers })).status()).toBe(403);
  }
  for (const headers of [hr, field]) {
    expect((await request.get(`/api/modules/payslips/${payslip.id}/pdf`, { headers })).status()).toBe(403);
    expect((await request.get('/api/payroll-runs/' + period, { headers })).status()).toBe(403);
  }
  expect((await request.get(`/api/modules/payslips/${payslip.id}/pdf`, { headers: payroll })).ok()).toBe(true);
  expect((await request.get(`/api/modules/agreements/${agreement.id}/pdf`)).status()).toBe(401);
  const hrAgreement = await request.get(`/api/modules/agreements/${agreement.id}/pdf`, { headers: hr });
  expect(hrAgreement.ok()).toBe(true);
  expect((await hrAgreement.body()).subarray(0, 4).toString()).toBe('%PDF');
  const correct = await request.post(`/api/modules/payslips/${payslip.id}/revision`, { headers: admin, data: { action: 'reissue', reason: 'Correct approved deduction' } });
  expect(correct.ok(), await correct.text()).toBe(true);
  const replacement = await correct.json() as ModuleRecord<'payslips'>;
  expect(replacement).toMatchObject({ version: 2, replacesId: payslip.id, state: 'draft' });
  const edited = await request.post(`/api/modules/payslips/${replacement.id}/edit`, {
    headers: admin,
    data: { updatedAt: replacement.updatedAt, fields: { ...replacement.input, deductions: 2000, notes: 'Corrected deduction' } },
  });
  expect(edited.ok(), await edited.text()).toBe(true);
  expect((await edited.json()).payroll.net).toBe(117231);
  for (const operation of ['submit', 'approve', 'issue']) await action('payslips', replacement, operation);
  const prior = await request.get(`/api/modules/payslips/${payslip.id}/record`, { headers: admin });
  expect((await prior.json()).supersededAt).toBeTruthy();
  const filtered = await request.get('/api/modules/attendance?' + new URLSearchParams({ project: standard.id, from: period + '-13', to: period + '-13' }), { headers: admin });
  expect((await filtered.json()).items.map((item: ModuleRecord) => item.id)).toEqual([attendance.id]);
  const territoryChanged = await action('projects', standard, 'update', { fields: { ...projectFields, territory: 'Jammu' } });
  expect(territoryChanged.input).toMatchObject({ territory: 'Jammu' });
  expect((await request.get('/api/modules/projects', { headers: assigned })).ok()).toBe(true);
  expect((await (await request.get('/api/modules/reports', { headers: assigned })).json()).items).toEqual([]);
  expect((await request.post('/api/modules/reports', { headers: assigned, data: reportFields })).status()).toBe(403);
  await action('credentials', account, 'reassign', { projectId: standard.id });
  expect((await request.post('/api/modules/reports', { headers: assigned, data: reportFields })).status()).toBe(403);
  const restoredReports = await request.get('/api/modules/reports', { headers: assigned });
  expect((await restoredReports.json()).items.map((item: ModuleRecord) => item.id).sort())
    .toEqual([report.id, fiberReport.id].sort());

  const hrArchive = await request.get(`/api/employees/${employeeId}/documents`, { headers: hr });
  expect((await hrArchive.json()).documents.map((item: ModuleRecord) => item.module).sort()).toEqual(['agreements','experience']);

  await page.getByRole('link', { name: 'Employees', exact: true }).click();
  await page.getByRole('button', { name: 'Sample ' + suffix, exact: true }).click();
  await page.getByRole('button', { name: 'Edit Details', exact: true }).click();
  await page.getByLabel('Position / Designation').fill('Operations Lead');
  await page.getByRole('button', { name: 'Save employee', exact: true }).click();
  await expect(page.locator('.employee-profile-card > header')).toContainText('Operations Lead');
  await expect(page.getByRole('heading', { name: 'History & issued documents' })).toBeVisible();
  await page.getByText('Employment and compensation history', { exact: true }).click();
  await expect(page.getByText('Role from Senior Operations Associate to Operations Lead', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  // The overview lists only queues with something waiting; open the empty correction queue directly.
  await page.evaluate(() => { window.location.hash = '#attendance?states=correction'; });
  await expect(page.getByRole('button', { name: 'Needs review', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-record-id="' + attendance.id + '"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'All records', exact: true }).click();
  await page.getByLabel('From', { exact: true }).fill(period + '-13');
  await page.getByLabel('To', { exact: true }).fill(period + '-13');
  await expect(page.locator('[data-record-id="' + attendance.id + '"]')).toBeVisible();

  const oversight = await request.get('/api/oversight', { headers: admin });
  expect(oversight.ok(), await oversight.text()).toBe(true);

  for (const [module, heading] of [
    ['projects', 'Projects'], ['government', 'Government projects'], ['attendance', 'Daily attendance'],
    ['performance', 'Performance tracking'], ['reports', 'Jio Fiber Reports'], ['agreements', 'Agreements'], ['payslips', 'Payslips'], ['experience', 'Experience letters'],
  ] as const) {
    await page.getByRole('link', { name: heading, exact: true }).click();
    await expect(page.locator('main h1:visible, main h2:visible').first()).toBeVisible();
    const headingLink = page.locator(`aside a[href="#${module}"]`);
    await expect(headingLink).toHaveAttribute('aria-current', 'page');
  }
  const deletedField = await request.post('/api/delete', { headers: admin, data: { type: 'staff', id: account.accountUid } });
  expect(deletedField.ok(), await deletedField.text()).toBe(true);
  expect((await request.get('/api/session', { headers: assigned })).status()).toBe(401);
  expect((await request.post(`/api/modules/credentials/${account.id}/action`, {
    headers: admin, data: { action: 'restore' },
  })).status()).toBe(404);
});

test('monthly CSV and employee attendance agree after an office-hours change', async ({ request, page }) => {
  const admin = await login(request, 'admin@example.test');
  const code = 'CAL-' + randomUUID().slice(0, 8).toUpperCase();
  const email = code.toLowerCase() + '@example.test';
  const employeeResponse = await request.post('/api/employees', { headers: admin, data: {
    code, email, name: 'Calendar ' + code, title: 'Associate', department: 'Operations',
    manager: 'Manager', location: 'Srinagar', project: 'Unassigned', joiningDate: '2026-11-01',
    status: 'Active', compensation: { model: 'fixed', base: 100000, housing: 0, allowances: 0 },
  } });
  expect(employeeResponse.status(), await employeeResponse.text()).toBe(201);
  const { id } = await employeeResponse.json();
  const invitation = await request.post('/api/employee-access/' + id, { headers: admin, data: { action: 'invite' } });
  expect(invitation.status(), await invitation.text()).toBe(201);
  const { invitationCode } = await invitation.json();
  const activation = await request.post(authUrl('resetPassword'), { data: { oobCode: invitationCode, newPassword: samplePassword } });
  expect(activation.ok(), await activation.text()).toBe(true);
  const employee = await login(request, email);
  for (const route of ['/api/session', '/api/employees', '/api/offers', '/api/staff-access', '/api/system/backup']) {
    expect((await request.get(route, { headers: employee })).status(), route).toBe(401);
  }
  expect((await request.get('/api/employee-portal/session', { headers: admin })).status()).toBe(403);
  const month = '2026-11';
  const saved = await request.get('/api/office-hours', { headers: admin });
  expect(saved.ok()).toBe(true);
  const original = await saved.json();
  const { monthlyTeamStatuses, reportDayStatus } = await import('../shared/employeeLeave');

  async function readReports() {
    const [teamResponse, employeeResponse] = await Promise.all([
      request.get('/api/modules/attendance/monthly?month=' + month, { headers: admin }),
      request.get('/api/employee-portal/attendance?month=' + month, { headers: employee }),
    ]);
    expect(teamResponse.ok(), await teamResponse.text()).toBe(true);
    expect(employeeResponse.ok(), await employeeResponse.text()).toBe(true);
    const team = (await teamResponse.json()).employees.find((row: { id: string }) => row.id === id);
    const personal = await employeeResponse.json() as import('../shared/employeePortal').EmployeeAttendance;
    expect(Object.keys(personal.calendar ?? {})).toHaveLength(30);
    const counts = Object.fromEntries(monthlyTeamStatuses.map(status => [status, 0]));
    for (const [date, calendarDay] of Object.entries(personal.calendar ?? {})) {
      const status = reportDayStatus({ date, calendarDay, today: personal.today, joiningDate: '2026-11-01', holidays: [] });
      if (status in counts) counts[status]++;
    }
    expect(team.counts).toEqual(counts);
    return { team, calendar: personal.calendar };
  }

  try {
    const before = await readReports();
    const change = await request.post('/api/office-hours', { headers: admin, data: {
      start: '10:15', end: '18:15', weekdays: [0, 6],
    } });
    expect(change.ok(), await change.text()).toBe(true);
    expect(await readReports()).toEqual(before);

    await page.goto('/#attendance');
    await page.getByLabel('Work email').fill('admin@example.test');
    await page.getByLabel('Password', { exact: true }).fill(samplePassword);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('button', { name: 'Monthly report', exact: true }).click();
    await page.getByLabel('Report month').fill(month);
    await page.getByRole('searchbox', { name: 'Employee or project' }).fill(code);
    await expect(page.getByText('Calendar ' + code, { exact: true })).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download CSV', exact: true }).click();
    const csv = await download;
    expect(csv.suggestedFilename()).toBe('AH-monthly-attendance-' + month + '.csv');
    const { readFileSync } = await import('node:fs');
    const { csvText } = await import('../src/csvFormat');
    expect(readFileSync((await csv.path())!, 'utf8')).toBe(csvText([
      ['Month', 'Employee ID', 'Employee', 'Project', ...monthlyTeamStatuses, 'Worked hours'],
      [month, code, 'Calendar ' + code, before.team.project,
        ...monthlyTeamStatuses.map(status => before.team.counts[status]), before.team.workedMinutes / 60],
    ]));
    await page.goto('/employee');
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(samplePassword);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
    await signOut.click();
    const confirmation = page.getByRole('dialog', { name: 'Sign out?' });
    await expect(confirmation).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeHidden();
    await expect(signOut).toBeFocused();
    await signOut.click();
    await confirmation.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByLabel('Work email')).toBeVisible();
  } finally {
    if (original) expect((await request.post('/api/office-hours', { headers: admin, data: original })).ok()).toBe(true);
  }
});


test('editing an issued JioFiber offer letter needs no reason and keeps one current row with the original PDF in history', async ({ request, page }) => {
  const admin = await login(request, 'admin@example.test');
  const suffix = randomUUID().slice(0, 8);
  const name = 'Agreement edit ' + suffix;
  const created = await request.post('/api/modules/agreements', { headers: admin, data: {
    particulars: { ...agreementParticulars(), code: 'AGR-' + suffix, name, joiningDate: '2026-11-13', address: 'Original address' },
    position: jioFiberRetainerRole, date: '2026-11-13',
    agreementReference: 'AHS/RET/' + suffix, monthlyBase: 1000000, monthlyActivationTarget: 390,
    profitShare: 0, fallback: 0, baseline: 0, multiplier: 1, privateRate: 0, governmentRate: 0, recruitmentScope: 'both',
  } });
  expect(created.ok(), await created.text()).toBe(true);
  const original = await created.json() as ModuleRecord<'agreements'>;
  const resource = '/api/modules/agreements/' + original.id;
  const issued = await request.post(resource + '/action', { headers: admin, data: { action: 'approve-and-issue' } });
  expect(issued.ok(), await issued.text()).toBe(true);
  const pdf = await request.get(resource + '/pdf', { headers: admin });
  expect(pdf.ok()).toBe(true);
  const originalHash = createHash('sha256').update(await pdf.body()).digest('hex');

  await page.goto('/#offers?type=jiofiber');
  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(samplePassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const originalRow = page.locator(`[data-record-id="${original.id}"]`);
  await originalRow.getByRole('button', { name: 'Edit offer letter for ' + name }).click();
  const form = page.locator('.agreement-form');
  await expect(form.getByLabel('Reason for revision')).toHaveCount(0);
  await expect(form.getByLabel(/^Emergency Contact|^Assigned Project/)).toHaveCount(0);
  await form.getByLabel('Complete Residential / Permanent Address').fill('Updated address');
  const saved = page.waitForResponse(response => response.url().endsWith(resource + '/revision') && response.request().method() === 'POST');
  await form.getByRole('button', { name: 'Save & Preview Changes' }).click();
  const response = await saved;
  expect(response.ok(), await response.text()).toBe(true);
  expect(response.request().postDataJSON()).not.toHaveProperty('reason');
  const draft = await response.json() as ModuleRecord<'agreements'>;
  expect(draft).toMatchObject({ state: 'draft', replacesId: original.id, input: { particulars: { address: 'Updated address' } } });
  const currentRow = page.locator(`[data-record-id="${draft.id}"]`);
  await page.getByRole('button', { name: 'Close document' }).click();
  await expect(originalRow).toHaveCount(0);
  await expect(currentRow).toBeVisible();
  await page.getByRole('link', { name: 'Document history' }).click();
  await expect(originalRow).toBeVisible();
  await expect(originalRow.getByText('Issued', { exact: true })).toBeVisible();

  const replacement = await request.post('/api/modules/agreements/' + draft.id + '/action', { headers: admin, data: { action: 'approve-and-issue' } });
  expect(replacement.ok(), await replacement.text()).toBe(true);
  const find = async (view: string, extra = '') => {
    const result = await request.get('/api/modules/agreements?view=' + view + '&q=' + encodeURIComponent(suffix) + extra, { headers: admin });
    expect(result.ok()).toBe(true);
    return (await result.json()).items.map((item: ModuleRecord) => item.id);
  };
  expect(await find('current')).toEqual([draft.id]);
  expect(await find('current', '&states=issued')).toEqual([draft.id]);
  expect(await find('history')).toEqual([original.id]);
  await page.getByRole('link', { name: 'Current documents' }).click();
  await expect(currentRow.getByText('Issued', { exact: true })).toBeVisible();
  await expect(originalRow).toHaveCount(0);
  await page.getByRole('link', { name: 'Document history' }).click();
  await expect(originalRow.getByText('Previous version', { exact: true })).toBeVisible();
  const prior = await request.get(resource + '/pdf', { headers: admin });
  expect(prior.ok()).toBe(true);
  expect(createHash('sha256').update(await prior.body()).digest('hex')).toBe(originalHash);
  await page.goto('/#employees');
  await page.getByRole('textbox', { name: 'Search employees' }).fill(suffix);
  await page.getByRole('row').filter({ hasText: name }).getByRole('button', { name: 'View documents', exact: true }).click();
  const button = page.locator(`[data-issued-id="${draft.id}"]`).getByRole('button', { name: 'JioFiber Telecalling Offer Letter', exact: true });
  await expect(button.locator('svg')).toHaveCount(0);
  await button.click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Download PDF' })).toBeVisible();
});


test('the main Agreements editor keeps the All Government Projects selection', async ({ request, page }) => {
  const headers = await login(request, 'admin@example.test');
  const suffix = randomUUID().slice(0, 8);
  const name = 'Government edit ' + suffix;
  const created = await request.post('/api/modules/agreements', { headers, data: {
    particulars: { ...agreementParticulars(), name, code: 'GOV-' + suffix, joiningDate: '2026-11-13' },
    projectId: allGovernmentProjectsId, position: 'Operation Head (Government Projects)', date: '2026-11-13',
    monthlyBase: 100000, profitShare: 35, fallback: 0, baseline: 0, multiplier: 1, privateRate: 0, governmentRate: 0, recruitmentScope: 'both',
  } });
  expect(created.ok(), await created.text()).toBe(true);
  const record = await created.json() as ModuleRecord<'agreements'>;
  await page.goto('/#agreements');
  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(samplePassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Edit agreement for ' + name, exact: true }).click();
  const form = page.locator('.agreement-form');
  await expect(form.getByRole('button', { name: /Assigned Project All Government Projects/ })).toBeVisible();
  await form.getByLabel('Complete Residential / Permanent Address').fill('Local test address');
  const saved = page.waitForResponse(response => response.url().endsWith(`/api/modules/agreements/${record.id}/edit`) && response.request().method() === 'POST');
  await form.getByRole('button', { name: 'Save & Preview Agreement' }).click();
  const edited = await saved;
  expect(edited.ok(), await edited.text()).toBe(true);
  expect(await edited.json()).toMatchObject({
    id: record.id, projectId: allGovernmentProjectsId, input: { particulars: { address: 'Local test address' } },
  });
});


for (const module of ['field-survey', 'political-survey-telecaller'] as const) {
  test(`${module} edits drafts and issued letters from the register and permanently deletes the selected version`, async ({ request, page }) => {
    const headers = await login(request, 'admin@example.test');
    const suffix = randomUUID().slice(0, 8);
    const name = 'Letter edit ' + suffix;
    const telecaller = module === 'political-survey-telecaller';
    const path = '/api/modules/' + module;
    const reference = 'AHS/QA/' + suffix;
    const email = suffix + '@example.test';
    const address = 'Sample residential address, Srinagar';
    const created = await request.post(path, { headers, data: {
      title: name, reference, date: '2026-12-15', startDate: '2026-12-10',
      phone: '', email, address, stipend: 1200000,
      ...(telecaller ? { position: 'Political Survey Telecaller' } : {
        position: 'Field Enumerator', joiningDate: '2026-12-10', area: 'Srinagar', paymentBasis: 'Fixed Stipend',
      }),
    } });
    expect(created.ok(), await created.text()).toBe(true);
    const original = await created.json() as ModuleRecord;
    const resource = path + '/' + original.id;
    if (telecaller) {
      for (const action of ['submit', 'approve-and-issue']) {
        const blocked = await request.post(resource + '/action', { headers, data: { action } });
        expect(blocked.status()).toBe(400);
        expect(await blocked.json()).toMatchObject({ error: expect.stringContaining('Enter the assigned') });
      }
      expect(await (await request.get(resource + '/record', { headers })).json()).toMatchObject({ state: 'draft' });
    }
    if (telecaller) await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#' + module);
    await page.getByLabel('Work email').fill('admin@example.test');
    await page.getByLabel('Password', { exact: true }).fill(samplePassword);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const originalRow = page.locator(`[data-record-id="${original.id}"]`);
    const form = page.locator('.survey-letter-form');
    await page.getByRole('button', { name: telecaller ? 'New Political Survey Telecaller letter' : 'New Field Election Survey letter', exact: true }).click();
    const referenceField = form.getByLabel('Reference number', { exact: true });
    const prefix = telecaller ? 'PST' : 'FS';
    await expect(referenceField).toHaveValue(new RegExp(`^AHS/${prefix}/[0-9]{4}-[0-9]{3,}$`));
    if (telecaller) {
      await expect(form.getByLabel('Monthly salary (INR)')).toHaveValue('15000');
      await expect(form.getByLabel('Confirmed onboarding date')).toBeVisible();
    } else {
      await expect(form.getByLabel('Monthly salary (INR)')).toHaveValue('12000');
      await expect(form.getByLabel('Role / Designation')).toHaveValue('Political Field Survey Executive');
    }
    await expect(form.getByLabel('Assigned State / Region / Location')).toBeVisible();
    await expect(form.getByLabel('Project start date', { exact: true })).toBeVisible();
    await expect(form.getByLabel('Engagement Type', { exact: true })).toHaveValue(
      telecaller ? 'Project-Based / Fixed-Term Engagement' : 'Project-Based Engagement',
    );
    const nextReference = await referenceField.inputValue();
    await expect(referenceField).toBeEditable();
    await referenceField.fill(reference.toLowerCase());
    await expect(referenceField).toHaveAttribute('aria-invalid', 'true');
    await expect(form.getByRole('alert')).toContainText('This reference number is already in use.');
    await referenceField.fill('AHS/AVAILABLE/' + suffix);
    await expect(referenceField).not.toHaveAttribute('aria-invalid', 'true');
    const newEmployeeCode = form.getByLabel('Employee ID', { exact: true });
    await expect(newEmployeeCode).toHaveValue(/^AH-EMP-[0-9]{3,}$/);
    await newEmployeeCode.fill('DEMO-001');
    await expect(newEmployeeCode).toHaveAttribute('aria-invalid', 'true');
    await expect(form.getByRole('alert')).toContainText('This Employee ID is already in use.');
    await newEmployeeCode.fill('SURVEY-AVAILABLE-' + suffix);
    await expect(newEmployeeCode).not.toHaveAttribute('aria-invalid', 'true');
    await form.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: telecaller ? 'New Political Survey Telecaller letter' : 'New Field Election Survey letter', exact: true }).click();
    await expect(referenceField).toHaveValue(nextReference);
    await form.getByRole('button', { name: 'Cancel', exact: true }).click();
    const edit = async (endpoint: string, newName: string) => {
      await originalRow.getByRole('button', { name: /^Edit letter for/ }).click();
      await form.getByLabel('Full name', { exact: true }).fill(newName);
      const engagementType = form.getByLabel('Engagement Type', { exact: true });
      const assignedLocation = form.getByLabel('Assigned State / Region / Location', { exact: true });
      const projectStartDate = form.getByLabel('Project start date', { exact: true });
      if (endpoint.endsWith('/edit')) {
        await engagementType.fill('Fixed-Term Survey Engagement');
        await assignedLocation.fill('South Srinagar');
        await projectStartDate.fill('2026-12-08');
      } else {
        await expect(engagementType).toHaveValue('Fixed-Term Survey Engagement');
        await expect(assignedLocation).toHaveValue('South Srinagar');
        await expect(projectStartDate).toHaveValue('2026-12-08');
      }

      if (telecaller) {
        const guardian = form.getByLabel('Father’s / Guardian’s Name', { exact: true });
        const birthDate = form.getByLabel('Date of Birth', { exact: true });
        const locality = form.getByLabel('City / District, State, PIN Code', { exact: true });
        if (endpoint.endsWith('/edit')) {
          await guardian.fill('Sample Guardian');
          await birthDate.fill('1996-04-03');
          await locality.fill('Srinagar, Jammu & Kashmir, 190001');
        } else {
          await expect(guardian).toHaveValue('Sample Guardian');
          await expect(birthDate).toHaveValue('1996-04-03');
          await expect(locality).toHaveValue('Srinagar, Jammu & Kashmir, 190001');
        }
      } else {
        const guardian = form.getByLabel('Father’s / Guardian’s Name', { exact: true });
        const remarks = form.getByLabel('Facility Remarks', { exact: true });
        if (endpoint.endsWith('/edit')) {
          await guardian.fill('Field Sample Guardian');
          await form.getByLabel('Assigned District', { exact: true }).fill('Srinagar');
          await form.getByRole('button', { name: /^Accommodation / }).first().click();
          await page.getByRole('option', { name: 'Provided', exact: true }).click();
          await remarks.fill('Report to the field office.');
        } else {
          await expect(guardian).toHaveValue('Field Sample Guardian');
          await expect(remarks).toHaveValue('Report to the field office.');
          await expect(form.getByRole('button', { name: /^Accommodation / }).first()).toContainText('Provided');
        }
      }
      const employeeCode = form.getByLabel('Employee ID', { exact: true });
      await expect(employeeCode).toBeVisible();
      if (endpoint.endsWith('/edit')) {
        await employeeCode.fill('SURVEY-' + suffix.toUpperCase());
        const pages = page.locator('.survey-preview figure');
        await expect(pages.nth(1)).toBeVisible();
        await pages.first().locator('canvas').hover();
        const pageOffset = () => page.evaluate(() => window.scrollY);
        const before = await pageOffset();
        await page.mouse.wheel(0, 100);
        await expect.poll(pageOffset).toBeGreaterThan(before);
        const below = await pageOffset();
        await page.mouse.wheel(0, -100);
        await expect.poll(pageOffset).toBeLessThan(below);
      }
      if (endpoint.endsWith('/revision')) await form.getByLabel('Reference number', { exact: true }).fill(reference + '-REV');
      const saved = page.waitForResponse(response => response.url().endsWith(endpoint) && response.request().method() === 'POST');
      await form.getByRole('button', { name: 'Save & Preview Letter' }).click();
      const response = await saved;
      expect(response.ok(), await response.text()).toBe(true);
      expect(response.request().postDataJSON()).not.toHaveProperty('reason');
      await page.getByRole('button', { name: 'Close document' }).click();
      return await response.json() as ModuleRecord;
    };
    expect(await edit(resource + '/edit', name + ' Draft')).toMatchObject({ id: original.id, title: name + ' Draft' });
    const issued = await request.post(resource + '/action', { headers, data: { action: 'approve-and-issue' } });
    expect(issued.ok(), await issued.text()).toBe(true);
    const firstIssue = await issued.json() as ModuleRecord;
    expect(firstIssue.employee?.name).toBe(name + ' Draft');
    expect(firstIssue.employee?.code).toBe('SURVEY-' + suffix.toUpperCase());
    expect(firstIssue.input).toMatchObject({ employeeId: firstIssue.employee!.id });
    const pdf = await request.get(resource + '/pdf', { headers });
    expect(pdf.ok()).toBe(true);
    const bytes = await pdf.body();
    expect(firstIssue.input).toMatchObject({
      engagementType: 'Fixed-Term Survey Engagement',
      ...(telecaller ? {
        assignedLocation: 'South Srinagar', projectStartDate: '2026-12-08', startDate: '2026-12-10',
        guardianName: 'Sample Guardian', dateOfBirth: '1996-04-03', residentialLocality: 'Srinagar, Jammu & Kashmir, 190001',
      } : { area: 'South Srinagar', startDate: '2026-12-08', guardianName: 'Field Sample Guardian',
        assignedDistrict: 'Srinagar', accommodation: 'Provided', facilityRemarks: 'Report to the field office.' }),
    });
    const loading = getDocument({ data: new Uint8Array(bytes) });
    try {
      const issuedPdf = await loading.promise;
      const pages = [];
      for (let number = 1; number <= issuedPdf.numPages; number++) {
        const content = await (await issuedPdf.getPage(number)).getTextContent();
        pages.push(content.items.flatMap(item => 'str' in item ? [item.str] : []).join(' '));
      }
      const text = pages.join(' ').replace(/\s+/g, ' ');
      expect(text).toMatch(/Engagement Type:? Fixed-Term Survey Engagement/);
      expect(text).toMatch(/Assigned State \/ Region \/ Location:? South Srinagar/);
      expect(text).toMatch(/Project Start Date:? 8 December 2026/);
      if (telecaller) {
        expect(text).toContain('Effective from the date confirmed after training (10 December 2026)');
        expect(text).toContain('Father’s / Guardian’s Name Sample Guardian');
        expect(text).toContain('Date of Birth 3 April 1996');
        expect(text).toContain('City / District, State, PIN Code Srinagar, Jammu & Kashmir, 190001');
      } else {
        expect(text).toContain('Accommodation Provided');
        expect(text).toContain('Facility Remarks Report to the field office.');
        expect(text).toContain('Father’s / Guardian’s Name Field Sample Guardian');
        expect(text).toMatch(/2\. NATURE OF THE POSITION.*3\. REPORTING & PROJECT SUPERVISION.*4\. POSITION OVERVIEW & JOB RESPONSIBILITIES.*5\. POSITION & ENGAGEMENT DETAILS/);
        expect(text).not.toContain('2. POSITION & ENGAGEMENT DETAILS');
        const duties = text.split('4.1 Key Responsibilities')[1]?.split('4.2 Field Execution Responsibilities')[0] ?? '';
        const labels = ['Field Survey', 'Public Interaction', 'Survey Data Collection', 'Ground Campaign Support',
          'Location Coverage', 'Daily Reporting', 'Data Accuracy', 'Team Coordination', 'Professional Conduct', 'Compliance'];
        expect(duties.match(/\d+\. (?:Field Survey|Public Interaction|Survey Data Collection|Ground Campaign Support|Location Coverage|Daily Reporting|Data Accuracy|Team Coordination|Professional Conduct|Compliance)/g))
          .toEqual(labels.map((label, index) => `${index + 1}. ${label}`));
        expect(duties).not.toContain('Responsibility Area');
        expect(text).toContain('12. AUTHORIZED APPROVAL & ACKNOWLEDGEMENT');
        expect(text).toContain('INR 12,000 (Fixed Stipend)');
      }
    } finally {
      await loading.destroy();
    }
    const hash = createHash('sha256').update(bytes).digest('hex');
    await page.reload();
    await expect(originalRow.getByText('Issued', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    const draft = await edit(resource + '/revision', name + ' Revised');
    expect(draft).toMatchObject({ state: 'draft', replacesId: original.id, title: name + ' Revised', input: { reference: reference + '-REV' } });
    await expect(originalRow).toHaveCount(0);
    const newResource = path + '/' + draft.id;
    const replacement = await request.post(newResource + '/action', { headers, data: { action: 'approve-and-issue' } });
    expect(replacement.ok(), await replacement.text()).toBe(true);
    expect((await replacement.json()).employee.id).toBe(firstIssue.employee!.id);
    const prior = await request.get(resource + '/pdf', { headers });
    expect(createHash('sha256').update(await prior.body()).digest('hex')).toBe(hash);
    const deleted = await request.post('/api/delete', { headers, data: { type: module, id: draft.id } });
    expect(deleted.ok(), await deleted.text()).toBe(true);
    expect((await request.get(newResource + '/record', { headers })).status()).toBe(404);
    expect((await request.get(newResource + '/pdf', { headers })).status()).toBe(404);
    const current = await request.get(path + '?view=current&q=' + suffix, { headers });
    expect((await current.json()).items).toEqual([]);
    const history = await request.get(path + '?view=history&q=' + suffix, { headers });
    expect((await history.json()).items).toMatchObject([{ id: original.id }]);

    await page.goto('/#employees');
    await page.getByRole('textbox', { name: 'Search employees' }).fill(suffix);
    const employeeRow = page.getByRole('row').filter({ hasText: name + ' Draft' });
    await employeeRow.getByRole('button', { name: `Open issued documents for ${name} Draft`, exact: true }).click();
    const preview = page.getByRole('dialog');
    await expect(preview.getByRole('link', { name: 'Download PDF' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Choose a document' })).toHaveCount(0);
    await preview.getByRole('button', { name: 'Close document' }).click();
    await employeeRow.getByRole('button', { name: 'View documents', exact: true }).click();
    const archive = page.locator('.employee-profile-history');
    await expect(archive.getByRole('heading', { name: 'History & issued documents' })).toBeVisible();
    const archivedLetter = archive.locator(`[data-issued-id="${original.id}"]`);
    await expect(archivedLetter.getByText(reference, { exact: true })).toBeVisible();
    await expect(archivedLetter.getByText(name + ' Draft', { exact: true })).toBeVisible();
    await expect(archivedLetter.getByText(email, { exact: true })).toBeVisible();
    await expect(archivedLetter.getByText(address, { exact: true })).toBeVisible();
    await expect(archivedLetter.getByText('₹12,000.00', { exact: true })).toBeVisible();
    await expect(archivedLetter.getByText('15 Dec 2026', { exact: true })).toBeVisible();
    if (telecaller) await expect(archivedLetter.getByText('Fixed monthly salary', { exact: true })).toBeVisible();
    else {
      await expect(archivedLetter.getByText('Fixed Stipend', { exact: true })).toBeVisible();
      await expect(archivedLetter.getByText('South Srinagar', { exact: true })).toBeVisible();
    }
    await expect(archive.locator(`[data-issued-id="${draft.id}"]`)).toHaveCount(0);
    const documentButton = archivedLetter.getByRole('button', {
      name: telecaller ? 'Political Survey Telecaller' : 'Field Election Survey Letter', exact: true,
    });
    await expect(documentButton.locator('svg')).toHaveCount(0);
    await documentButton.click();
    await expect(page.getByRole('dialog').getByRole('link', { name: 'Download PDF' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
}


test('manual agreements and both survey letters create or link one employee only at issuance', async ({ request }) => {
  const headers = await login(request, 'admin@example.test');
  const suffix = randomUUID().slice(0, 8);
  const name = 'Issuance employee ' + suffix;
  const phone = '7' + String(parseInt(suffix, 16)).padStart(10, '0').slice(-9);
  const email = suffix + '@example.test';
  const project = await request.post('/api/modules/projects', { headers, data: {
    title: 'Issuance project ' + suffix, client: 'Sample client', territory: 'Srinagar', manager: 'Sample manager', stage: 'Active', notes: '',
  } });
  expect(project.ok(), await project.text()).toBe(true);
  const survey = { title: name, date: '2026-12-15', startDate: '2026-12-10', email, phone, address: '', stipend: 1200000 };
  const drafts = await Promise.all([
    ['agreements', {
      particulars: { ...agreementParticulars(), code: 'AGR-' + suffix, name, joiningDate: '2026-12-10', email, phone },
      projectId: (await project.json()).id, position: jioFiberRetainerRole, date: '2026-12-15',
      agreementReference: 'AHS/RET/' + suffix, monthlyBase: 1000000, monthlyActivationTarget: 390,
      profitShare: 0, fallback: 0, baseline: 0, multiplier: 1, privateRate: 0, governmentRate: 0, recruitmentScope: 'both',
    }],
    ['field-survey', { ...survey, email: '', phone: '+91 ' + phone, reference: 'AHS/FS/' + suffix,
      position: 'Field Enumerator', joiningDate: '2026-12-10', area: 'Srinagar', paymentBasis: 'Fixed Stipend' }],
    ['political-survey-telecaller', { ...survey, email: email.toUpperCase(), phone: '', reference: 'AHS/PST/' + suffix, position: 'Political Survey Telecaller', assignedLocation: 'Srinagar constituency' }],
  ].map(async ([module, data]) => {
    const response = await request.post('/api/modules/' + module, { headers, data });
    expect(response.ok(), await response.text()).toBe(true);
    return await response.json() as ModuleRecord;
  }));
  const employees = async () => {
    const response = await request.get('/api/employees?q=' + suffix, { headers });
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).items;
  };
  const action = async (record: ModuleRecord, action: string) => {
    const response = await request.post(`/api/modules/${record.module}/${record.id}/action`, { headers, data: { action } });
    expect(response.ok(), await response.text()).toBe(true);
    return await response.json() as ModuleRecord;
  };
  expect(await employees()).toEqual([]);
  await action(drafts[0], 'submit');
  await action(drafts[0], 'approve');
  expect(await employees()).toEqual([]);
  const agreement = await action(drafts[0], 'issue');
  const employeeId = agreement.employee!.id;
  expect(agreement.input).toMatchObject({ employeeId });
  expect(await employees()).toMatchObject([{ id: employeeId, name, email, phone, manager: 'Sample manager', compensation: { base: 0 } }]);

  const issued = await Promise.all(drafts.slice(1).map(record => action(record, 'approve-and-issue')));
  for (const letter of issued) {
    expect(letter.employee?.id).toBe(employeeId);
    expect(letter.input).toMatchObject({ employeeId });
    const response = await request.get(`/api/modules/${letter.module}/${letter.id}/pdf`, { headers });
    expect(response.ok()).toBe(true);
    const loading = getDocument({ data: new Uint8Array(await response.body()) });
    try {
      const header = (await (await (await loading.promise).getPage(1)).getTextContent()).items
        .flatMap(item => 'str' in item && item.transform[5] > 740 ? [item.str] : []).join(' ');
      expect(header).toMatch(/Employee ID:/);
      expect(header).toContain(letter.employee!.code);
    } finally {
      await loading.destroy();
    }
    expect((await action(letter, 'issue')).employee?.id).toBe(employeeId);
  }
  expect(await employees()).toHaveLength(1);
  const archive = await request.get('/api/employees/' + employeeId + '/documents', { headers });
  expect(archive.ok(), await archive.text()).toBe(true);
  expect((await archive.json()).documents.map((record: ModuleRecord) => record.id).sort())
    .toEqual(drafts.map(record => record.id).sort());
});


test('concurrent first issuance in both survey registers creates one employee', async ({ request }) => {
  const headers = await login(request, 'admin@example.test');
  const suffix = randomUUID().slice(0, 8);
  const common = { title: 'Concurrent employee ' + suffix, date: '2026-12-15', startDate: '2026-12-10',
    email: suffix + '@example.test', phone: '', address: '', stipend: 1200000 };
  const create = async (module: string, fields: object) => {
    const resource = '/api/modules/' + module;
    const draft = await request.post(resource, { headers, data: { ...common, ...fields } });
    expect(draft.ok(), await draft.text()).toBe(true);
    return resource + '/' + (await draft.json()).id + '/action';
  };
  const employeeCode = 'SURVEY-' + suffix.toUpperCase();
  const field = { reference: pendingSurveyReference, employeeCode, position: 'Field Enumerator',
    joiningDate: '2026-12-10', area: 'Srinagar', paymentBasis: 'Fixed Stipend' };
  const customReference = 'AHS/FS/CUSTOM-' + suffix;
  const customAttempts = await Promise.all([customReference, customReference.toUpperCase()].map(reference =>
    request.post('/api/modules/field-survey', { headers, data: { ...common, ...field, reference } })));
  expect(customAttempts.map(response => response.status()).sort()).toEqual([201, 409]);
  const customSaved = await customAttempts.find(response => response.ok())!.json();
  expect(customSaved.input.reference.toUpperCase()).toBe(customReference.toUpperCase());
  const customRejected = await customAttempts.find(response => !response.ok())!.text();
  expect(customRejected).toContain('This reference number is already in use.');
  const otherRegister = await request.post('/api/modules/political-survey-telecaller', { headers, data: {
    ...common, reference: customReference, employeeCode, position: 'Political Survey Telecaller', assignedLocation: 'Srinagar constituency',
  } });
  expect(otherRegister.status()).toBe(409);
  const [fieldOne, fieldTwo, telecaller] = await Promise.all([
    create('field-survey', field),
    create('field-survey', field),
    create('political-survey-telecaller', { reference: pendingSurveyReference, employeeCode, position: 'Political Survey Telecaller', assignedLocation: 'Srinagar constituency' }),
  ]);
  const firstDraft = await request.get(fieldOne.replace('/action', '/record'), { headers });
  const secondDraft = await request.get(fieldTwo.replace('/action', '/record'), { headers });
  const references = [(await firstDraft.json()).input.reference, (await secondDraft.json()).input.reference];
  for (const ref of references) expect(ref).toMatch(/^AHS\/FS\/2026-[0-9]{3,}$/);
  const [first, next] = references.map(ref => Number(ref.split('-').at(-1))).sort((a, b) => a - b);
  expect(next).toBe(first + 1);
  const nextNumber = await request.get('/api/modules/field-survey/next-reference?year=2026', { headers });
  const { employeeCode: suggestedCode } = await nextNumber.json();
  expect(suggestedCode).toMatch(/^AH-EMP-[0-9]{3,}$/);
  const autoPath = await create('political-survey-telecaller', {
    reference: pendingSurveyReference, position: 'Political Survey Telecaller', assignedLocation: 'Srinagar constituency',
    title: 'Automatic ID ' + employeeCode.slice(7).split('').reverse().join(''), email: 'automatic-' + randomUUID().slice(0, 8) + '@example.test',
  });
  const autoIssued = await request.post(autoPath, { headers, data: { action: 'approve-and-issue' } });
  expect(autoIssued.ok(), await autoIssued.text()).toBe(true);
  expect((await autoIssued.json()).employee.code).toBe(suggestedCode);
  const paths = [fieldOne, telecaller];
  const issued = await Promise.all(paths.map(async path => {
    const response = await request.post(path, { headers, data: { action: 'approve-and-issue' } });
    expect(response.ok(), await response.text()).toBe(true);
    return await response.json() as ModuleRecord;
  }));
  const response = await request.get('/api/employees?q=' + suffix, { headers });
  const { items } = await response.json();
  expect(items).toHaveLength(1);
  expect(issued.map(record => record.employee?.id)).toEqual([employeeCode, employeeCode]);
  expect(issued[1].input).toMatchObject({ reference: expect.stringMatching(/^AHS\/PST\/2026-[0-9]{3,}$/), employeeCode });

  const later = await create('political-survey-telecaller', {
    reference: 'AHS/PST/LATER-' + suffix, position: 'Political Survey Telecaller', assignedLocation: 'Srinagar constituency', startDate: '2027-01-10', email: '',
  });
  const issueLater = () => request.post(later, { headers, data: { action: 'approve-and-issue' } });
  expect((await issueLater()).status()).toBe(409);
  const draftUrl = later.replace(/\/action$/, '');
  const draft = await (await request.get(draftUrl + '/record', { headers })).json();
  expect(draft.state).toBe('draft');
  const linked = await request.post(draftUrl + '/edit', { headers, data: {
    updatedAt: draft.updatedAt, fields: { ...draft.input, employeeId: items[0].id },
  } });
  expect(linked.ok(), await linked.text()).toBe(true);
  const finished = await issueLater();
  expect(finished.ok(), await finished.text()).toBe(true);
  expect((await finished.json()).employee.id).toBe(items[0].id);
  expect((await (await request.get('/api/employees?q=' + suffix, { headers })).json()).items).toHaveLength(1);
});

test('survey and employee numbering reuse a freed number and step over occupied numbers', async ({ request }) => {
  const headers = await login(request, 'admin@example.test');
  const suffix = randomUUID().slice(0, 8);
  const year = String(4000 + parseInt(suffix, 16) % 5000);
  const path = '/api/modules/field-survey';
  const date = year + '-01-01';
  const prefix = 'AHS/FS/' + year + '-';
  const fields = { title: 'Gap test ' + suffix, date, startDate: date, joiningDate: date, phone: '', email: '',
    address: '', position: 'Field Enumerator', area: 'Srinagar', stipend: 1200000, paymentBasis: 'Fixed Stipend' };
  const save = async (reference: string) => {
    const response = await request.post(path, { headers, data: { ...fields, reference } });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  await save(prefix + '001');
  const second = await save(prefix + '002');
  await save(prefix + '003');
  await save(prefix + '005');
  const edited = await request.post(path + '/' + second.id + '/edit', { headers, data: {
    updatedAt: second.updatedAt, fields: { ...second.input, reference: prefix + '006' },
  } });
  expect(edited.ok(), await edited.text()).toBe(true);
  expect((await save(pendingSurveyReference)).input.reference).toBe(prefix + '002');
  expect((await save(pendingSurveyReference)).input.reference).toBe(prefix + '004');
  expect((await save(pendingSurveyReference)).input.reference).toBe(prefix + '007');

  const nextCode = async () => (await (await request.get('/api/employees/next-code', { headers })).json()).code;
  const available = await nextCode();
  const add = async (code: string, name: string) => {
    const response = await request.post('/api/employees', { headers, data: {
      code, name, email: name.replaceAll(' ', '') + '@example.test', department: 'Operations', title: 'Associate',
      location: 'Srinagar', manager: 'Manager', project: 'Unassigned', joiningDate: '2026-12-15', status: 'Inactive',
      compensation: { model: 'fixed', base: 1000000, housing: 0, allowances: 0 },
    } });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const originalEmployee = await add(available, 'Gap original ' + suffix);
  const letter = await request.post(path, { headers, data: {
    ...fields, title: originalEmployee.name, employeeId: originalEmployee.id, employeeCode: available,
    reference: pendingSurveyReference,
  } });
  expect(letter.ok(), await letter.text()).toBe(true);
  const { id: letterId } = await letter.json();
  const issued = await request.post(path + '/' + letterId + '/action', { headers, data: { action: 'approve-and-issue' } });
  expect(issued.ok(), await issued.text()).toBe(true);
  const pdfPath = path + '/' + letterId + '/pdf';
  const originalPdf = await request.get(pdfPath, { headers });
  expect(originalPdf.ok()).toBe(true);
  const checksum = createHash('sha256').update(await originalPdf.body()).digest('hex');
  const editEmployee = (code: string) => request.post('/api/employees/' + originalEmployee.id, {
    headers, data: { ...originalEmployee, code, manualEngagementPay: null },
  });
  const duplicate = await editEmployee('DEMO-001');
  expect(duplicate.status()).toBe(409);
  const movedCode = 'MOVED-' + suffix.toUpperCase();
  const moved = await editEmployee(movedCode);
  expect(moved.ok(), await moved.text()).toBe(true);
  expect(await moved.json()).toMatchObject({ id: originalEmployee.id, code: movedCode });
  expect(await nextCode()).toBe(available);
  const reused = await add(available, 'Gap reuse ' + suffix);
  expect(reused.code).toBe(available);
  expect(reused.id).not.toBe(originalEmployee.id);
  const archive = async (id: string) => {
    const response = await request.get('/api/employees/' + id + '/documents', { headers });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  expect((await archive(originalEmployee.id)).documents).toMatchObject([{ id: letterId }]);
  expect((await archive(reused.id)).documents).toEqual([]);
  const archivedPdf = await request.get(pdfPath, { headers });
  expect(archivedPdf.ok()).toBe(true);
  expect(createHash('sha256').update(await archivedPdf.body()).digest('hex')).toBe(checksum);
});

for (const source of ['agreements', 'field-survey', 'political-survey-telecaller'] as const) {
  test(`offer prefill reuses the employee from ${source} and saves edited terms only to the offer`, async ({ request, page }) => {
    if (source === 'field-survey') await page.setViewportSize({ width: 390, height: 844 });
    const headers = await login(request, 'admin@example.test');
    const suffix = randomUUID().slice(0, 8);
    const name = 'Offer Prefill ' + suffix;
    const code = 'PREFILL-' + suffix.toUpperCase();
    const email = suffix + '@example.test';
    const startsOn = '2026-12-10';
    const shared = { employeeCode: code, title: name, date: '2026-12-15', startDate: startsOn, phone: '', email, address: 'Srinagar', stipend: 1200000 };
    const create = async (path: string, data: object) => {
      const response = await request.post(path, { headers, data });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    let input: object;
    if (source === 'agreements') {
      const project = await create('/api/modules/projects', {
        title: 'Offer Prefill Project ' + suffix, client: 'Sample client', territory: 'Srinagar', manager: 'Sample manager', stage: 'Active', notes: '',
      });
      input = {
        particulars: { ...agreementParticulars(), code, name, joiningDate: startsOn, email },
        projectId: project.id, position: jioFiberRetainerRole, date: '2026-12-15', agreementReference: 'AHS/RET/OFFER-' + suffix,
        monthlyBase: 1000000, monthlyActivationTarget: 390, profitShare: 0, fallback: 0, baseline: 0, multiplier: 1, privateRate: 0, governmentRate: 0, recruitmentScope: 'both',
      };
    } else if (source === 'field-survey') {
      input = { ...shared, reference: 'AHS/FS/OFFER-' + suffix, position: 'Field Enumerator', joiningDate: startsOn, area: 'Srinagar', paymentBasis: 'Fixed Stipend' };
    } else {
      input = { ...shared, reference: 'AHS/PST/OFFER-' + suffix, position: 'Political Survey Telecaller', assignedLocation: 'Srinagar constituency' };
    }
    const sourceDraft = await create('/api/modules/' + source, input);
    const sourceIssued = await create(`/api/modules/${source}/${sourceDraft.id}/action`, { action: 'approve-and-issue' });
    const employeeId = sourceIssued.employee.id;

    await page.goto('/#offers');
    await page.getByLabel('Work email').fill('admin@example.test');
    await page.getByLabel('Password', { exact: true }).fill(samplePassword);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'New offer letter', exact: true }).click();
    await page.getByRole('button', { name: /^Employee — Enter details manually/ }).click();
    await page.getByRole('option', { name: `${name} · ${code}`, exact: true }).click();
    const form = page.locator('.employee-form');
    await expect(form.getByLabel('Full name', { exact: true })).toHaveValue(name);
    await expect(form.getByLabel('Employee ID', { exact: true })).toHaveValue(code);
    await expect(form.getByLabel('Employee ID', { exact: true })).not.toBeEditable();
    await expect(form.getByLabel('Email', { exact: true })).toHaveValue(email);
    await expect(form.getByLabel('Joining date', { exact: true })).toHaveValue(startsOn);
    const salary = form.getByLabel('Base salary (INR)', { exact: true });
    await expect(salary).toHaveValue(source === 'political-survey-telecaller' ? '12000' : '');
    await form.getByLabel('Position / Designation', { exact: true }).fill('Regional coordinator');
    await form.getByLabel('Joining date', { exact: true }).fill('2026-12-20');
    await form.getByLabel('Assigned project', { exact: true }).fill('Field operations');
    await salary.fill('25000');

    const saved = page.waitForResponse(response => response.url().endsWith('/api/offers') && response.request().method() === 'POST');
    await form.getByRole('button', { name: 'Save & preview' }).click();
    const draft = await saved;
    expect(draft.ok(), await draft.text()).toBe(true);
    const offer = await draft.json();
    expect(offer.employee).toMatchObject({ id: employeeId, code, title: 'Regional coordinator', joiningDate: '2026-12-20', project: 'Field operations', compensation: { base: 2500000 } });

    const issuance = page.waitForResponse(response => response.url().endsWith(`/api/offers/${offer.id}/action`) && response.request().method() === 'POST');
    await page.getByRole('dialog').getByRole('button', { name: 'Approve & issue', exact: true }).click();
    const issued = await issuance;
    expect(issued.ok(), await issued.text()).toBe(true);
    await expect(page.getByRole('dialog').getByTitle('Issued PDF')).toBeVisible();

    const archive = await (await request.get(`/api/employees/${employeeId}/documents`, { headers })).json();
    expect(archive.items).toMatchObject([{ id: offer.id, employee: { id: employeeId, title: 'Regional coordinator' } }]);
    expect(archive.documents).toMatchObject([{ id: sourceDraft.id }]);
    const directory = await (await request.get('/api/employees?q=' + suffix, { headers })).json();
    expect(directory.items).toHaveLength(1);
    expect(directory.items[0]).toMatchObject({ id: employeeId, title: sourceIssued.employee.title, joiningDate: startsOn, compensation: sourceIssued.employee.compensation });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
}

test('all agreement roles fill and validate employee ID without switching to JioFiber', async ({ page, request }) => {
  const headers = await login(request, 'admin@example.test');
  const next = await request.get('/api/employees/next-code', { headers });
  expect(next.ok()).toBe(true);
  const { code } = await next.json() as { code: string };

  await page.goto('/#agreements');
  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(samplePassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'New employee agreement', exact: true }).click();
  const form = page.locator('.agreement-form');
  const employeeId = form.getByLabel('Employee ID', { exact: true });
  await expect(form.getByRole('radio', { name: /^Project Manager/ })).toBeChecked();
  await expect(employeeId).toHaveValue(code);
  const roles = ['Relationship Manager', 'Sales Manager', 'Full Stack Web Developer', 'HR / Talent Acquisition',
    'Operation Head (Government Projects)', 'Project Manager'];
  for (const role of roles) {
    await form.getByText(role, { exact: true }).click();
    await expect(employeeId).toHaveAttribute('required', '');
    await expect(employeeId).toHaveValue(code);
  }
  await employeeId.fill('DEMO-001');
  await expect(form.getByRole('alert')).toHaveText('This employee ID is already in use.');
  await expect(form.getByRole('button', { name: 'Save & Preview Agreement' })).toBeDisabled();

  await form.getByRole('button', { name: /^Employee — Enter details manually/ }).click();
  await page.getByRole('option', { name: /Amina Dar · DEMO-001/ }).click();
  await expect(form.getByLabel('Employee Full Name')).toHaveValue('Amina Dar');
  await expect(employeeId).toHaveValue('DEMO-001');
  await expect(employeeId).not.toBeEditable();
  await expect(form.getByRole('alert')).toHaveCount(0);
  for (const role of roles) {
    await form.getByText(role, { exact: true }).click();
    await expect(employeeId).toHaveValue('DEMO-001');
    await expect(employeeId).not.toBeEditable();
  }

  await page.goto('/#government');
  const governmentForm = page.locator('.government-agreement-form');
  await expect(governmentForm.getByLabel('Employee ID', { exact: true })).toHaveValue(code);
});

test('offer letter tabs open the right forms and JioFiber references auto-fill and prevent duplicates', async ({ page, request }) => {
  const headers = await login(request, 'admin@example.test');
  const suffix = randomUUID().slice(0, 8);
  const project = await request.post('/api/modules/projects', { headers, data: {
    title: 'JioFiber Telecalling Reference ' + suffix, client: 'Sample client', territory: 'Srinagar', manager: 'Sample manager',
    startsOn: '2026-11-01', endsOn: '2027-01-31', stage: 'Active', notes: '',
  } });
  expect(project.ok()).toBe(true);
  const projectId = (await project.json()).id;
  const path = '/api/modules/agreements';
  let year = 2070;
  for (; year < 2200; year++) {
    const response = await request.get(path + '/next-reference?year=' + year, { headers });
    expect(response.ok()).toBe(true);
    if ((await response.json()).reference === 'AHS/JF/RET/' + year + '-001') break;
  }
  const prefix = 'AHS/JF/RET/' + year + '-';
  const date = year + '-03-01';
  const input = (index: number, agreementReference: string) => ({
    particulars: { ...agreementParticulars(), code: 'RET-' + suffix + '-' + index, name: 'Reference Test ' + suffix + ' ' + index, joiningDate: date },
    date, projectId, position: jioFiberRetainerRole, agreementReference, monthlyBase: 1000000, monthlyActivationTarget: 390,
    profitShare: 0, fallback: 0, baseline: 0, multiplier: 1, privateRate: 0, governmentRate: 0, recruitmentScope: 'both',
  });

  // Automatic allocation retries if two requests initially select the same number.
  const { pendingAgreementReference } = await import('../shared/modules');
  const records = await Promise.all([1, 2].map(async index => {
    const response = await request.post(path, { headers, data: input(index, pendingAgreementReference) });
    expect(response.ok(), await response.text()).toBe(true);
    return await response.json() as ModuleRecord<'agreements'>;
  }));
  expect(records.map(record => record.input.agreementReference).sort()).toEqual([prefix + '001', prefix + '002']);
  const second = records.find(record => record.input.agreementReference === prefix + '002')!;
  const edit = await request.post(path + '/' + second.id + '/edit', { headers, data: {
    updatedAt: second.updatedAt, fields: { ...second.input, agreementReference: prefix + '015' },
  } });
  expect(edit.ok(), await edit.text()).toBe(true);
  const duplicate = await request.post(path, { headers, data: input(3, (prefix + '015').toLowerCase()) });
  expect(duplicate.status()).toBe(409);

  await page.goto('/#offers');
  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(samplePassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const tabs = page.getByRole('navigation', { name: 'Offer letter types' });
  await expect(tabs.getByRole('link')).toHaveText(['Current offers', 'JioFiber', 'Field Survey', 'Political Survey']);
  await expect(page.getByRole('button', { name: 'New offer letter', exact: true })).toBeVisible();
  const sidebar = page.getByRole('navigation', { name: 'Main sections' });
  await expect(sidebar.getByRole('link', { name: 'Field Election Survey Letter' })).toHaveCount(0);
  await expect(sidebar.getByRole('link', { name: 'Political Survey Telecaller' })).toHaveCount(0);
  for (const [label, button, heading] of [
    ['Field Survey', 'New Field Election Survey letter', 'New engagement letter'],
    ['Political Survey', 'New Political Survey Telecaller letter', 'New telecaller letter'],
  ]) {
    await tabs.getByRole('link', { name: label }).click();
    await expect(sidebar.getByRole('link', { name: 'Offer letters' })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('button', { name: button }).click();
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
  }
  await tabs.getByRole('link', { name: 'JioFiber', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'JioFiber Telecalling Offer Letter', exact: true })).toBeVisible();
  await expect(page.getByText('Prepare and issue work-from-home offers for JioFiber telecalling.', { exact: true })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: records[0].title })).toBeVisible();
  await page.getByRole('link', { name: 'Document history' }).click();
  await expect(tabs.getByRole('link', { name: 'JioFiber', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'Current documents' }).click();
  await page.getByRole('button', { name: 'New JioFiber offer letter' }).click();
  const form = page.locator('.agreement-form');
  await expect(form.getByRole('radio', { name: /^JioFiber/ })).toBeChecked();
  await expect(form.getByLabel('Designation', { exact: true })).toHaveValue('Telecalling Executive');
  await expect(form.getByRole('heading', { name: 'JioFiber Telecalling Target Compensation & Verification', exact: true })).toBeVisible();
  await expect(form.getByText('Official Backend Report Rule & ZTP Enforcement', { exact: true })).toBeVisible();
  await expect(form.getByText(/Only the official backend report received.*with zero payout\.$/)).toBeVisible();
  await expect(form.getByLabel(/^Emergency Contact|^Assigned Project/)).toHaveCount(0);
  await form.getByRole('radio', { name: /^Team Lead/ }).check();
  await expect(form.getByLabel('Designation', { exact: true })).toHaveValue('Team Lead');
  await expect(form.getByLabel(/^Emergency Contact|^Assigned Project/)).toHaveCount(0);
  await expect(form.getByRole('heading', { name: 'JioFiber Team Lead Target Compensation & Verification', exact: true })).toBeVisible();
  await expect(form.getByText('Official Backend Report Rule & ZTP Enforcement', { exact: true })).toBeVisible();
  await expect(form.getByText(/Only the official backend report received.*with zero payout\.$/)).toBeVisible();
  await expect(form.getByLabel('Monthly payout at team target (INR)')).toHaveValue('10000');
  await expect(form.getByLabel('Monthly team activation target')).toHaveValue('390');
  await expect(form.getByText('Payment starts at 10 officially verified team activations.', { exact: false })).toBeVisible();
  await form.getByLabel('Issue Date').fill(date);
  const reference = form.getByLabel('Offer reference');
  await expect(reference).toHaveValue(prefix + '002');
  await reference.fill(prefix + '015');
  await expect(reference).toHaveAttribute('aria-invalid', 'true');
  await expect(form.getByRole('alert')).toHaveText('This reference number is already in use.');
  const save = form.getByRole('button', { name: 'Save & Preview Letter' });
  await expect(save).toBeDisabled();

  await reference.fill(prefix + '002');
  await expect(form.getByLabel('Employee ID', { exact: true })).toHaveValue(/^AH-EMP-\d+$/);
  await form.getByLabel('Employee ID', { exact: true }).fill('UI-RET-' + suffix.toUpperCase());
  await form.getByLabel('Employee Full Name').fill('Team Lead Offer ' + suffix);
  await form.getByLabel('Email ID').fill('jio-offer-' + suffix + '@example.test');
  const post = page.waitForResponse(response => response.url().endsWith(path) && response.request().method() === 'POST');
  await save.click();
  const saved = await post;
  expect(saved.ok(), await saved.text()).toBe(true);
  const offer = await saved.json() as ModuleRecord<'agreements'>;
  expect(offer.input).toMatchObject({ position: jioFiberRetainerRole, agreementReference: prefix + '002', customDesignation: 'Team Lead' });
  expect(offer.input).not.toHaveProperty('projectId');
  const dialog = page.getByRole('dialog', { name: 'JioFiber Telecalling Offer Letter · ' + offer.title });
  async function expectTeamLeadPdf(bytes: Uint8Array) {
    const loading = getDocument({ data: bytes });
    try {
      const pdf = await loading.promise;
      expect((await pdf.getMetadata()).info).toMatchObject({ Title: 'Team Lead Confirmation Letter' });
      const pages = [];
      for (let number = 1; number <= pdf.numPages; number++) {
        const content = await (await pdf.getPage(number)).getTextContent();
        pages.push(content.items.flatMap(item => 'str' in item ? [item.str] : []).join(' '));
      }
      const text = pages.join(' ').replace(/\s+/g, ' ');
      expect(text).toContain('Confirmation Letter for Engagement as Team Lead');
      expect(text).toContain('Team Lead Target Compensation & Verification');
      expect(text).toContain('supervise the assigned telecalling team');
      expect(text).toContain('Monthly Team Target: 390 Verified Activations');
      expect(text).not.toMatch(/\bjio\s*(?:air\s*)?fib(?:er|re)\b|\bair\s*fib(?:er|re)\b|\breliance\s+jio\b/i);
      expect(text).not.toContain('as a Telecalling Executive');
    } finally {
      await loading.destroy();
    }
  }
  const draftDownload = dialog.getByRole('link', { name: 'Download PDF' });
  await expect(draftDownload).toBeVisible();
  const draftBytes = await draftDownload.evaluate(async (link: HTMLAnchorElement) =>
    Array.from(new Uint8Array(await (await fetch(link.href)).arrayBuffer())));
  await expectTeamLeadPdf(new Uint8Array(draftBytes));
  const issuance = page.waitForResponse(response => response.url().endsWith(path + '/' + offer.id + '/action') && response.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Approve & issue' }).click();
  expect((await issuance).ok()).toBe(true);
  await expect(dialog.getByRole('link', { name: 'Download PDF' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close document' }).click();
  const pdfResponse = await request.get(path + '/' + offer.id + '/pdf', { headers });
  expect(pdfResponse.ok()).toBe(true);
  await expectTeamLeadPdf(new Uint8Array(await pdfResponse.body()));
  const record = await (await request.get(path + '/' + offer.id + '/record', { headers })).json();
  expect(record).toMatchObject({ state: 'issued', employee: { code: 'UI-RET-' + suffix.toUpperCase() } });

  await sidebar.getByRole('link', { name: 'Agreements', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Saved Agreements Registry' })).toBeVisible();
  await expect(page.locator(`[data-record-id="${offer.id}"]`)).toHaveCount(0);
  const query = new URLSearchParams({ excludePosition: jioFiberRetainerRole, q: offer.title, view: 'current' });
  const agreements = await request.get(path + '?' + query, { headers });
  expect(agreements.ok()).toBe(true);
  expect((await agreements.json()).items).toEqual([]);
});
