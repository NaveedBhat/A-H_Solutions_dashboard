import { createHash, randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { allGovernmentProjectsId, type ModuleKey, type ModuleRecord } from '../shared/modules';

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
  const report = await add('reports', reportFields);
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
  expect((await (await request.get('/api/modules/reports', { headers: assigned })).json()).items).toHaveLength(1);

  const hrArchive = await request.get(`/api/employees/${employeeId}/documents`, { headers: hr });
  expect((await hrArchive.json()).documents.map((item: ModuleRecord) => item.module).sort()).toEqual(['agreements','experience']);

  await page.getByRole('link', { name: 'Employees', exact: true }).click();
  await page.getByRole('button', { name: 'Sample ' + suffix, exact: true }).click();
  await page.getByRole('button', { name: 'Edit Details', exact: true }).click();
  await page.getByLabel('Position / Designation').fill('Operations Lead');
  await page.getByRole('button', { name: 'Save employee', exact: true }).click();
  await expect(page.locator('.employee-profile-card header')).toContainText('Operations Lead');
  await page.getByText('History & issued documents', { exact: true }).click();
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
    ['projects', 'Projects'], ['government', 'Government projects'], ['credentials', 'TL / ASM Credentials'], ['attendance', 'Daily attendance'],
    ['performance', 'Performance tracking'], ['reports', 'Jio Fiber & GPay Reports'], ['agreements', 'Agreements'], ['payslips', 'Payslips'], ['experience', 'Experience letters'],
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
