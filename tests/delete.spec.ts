import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';

const emulator = 'http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1';
const password = 'LocalPreview26!';
async function login(request: APIRequestContext, account: string) {
  const response = await request.post(`${emulator}/accounts:signInWithPassword?key=local-emulator`,
    { data: { email: account + '@example.test', password, returnSecureToken: true } });
  expect(response.ok()).toBe(true);
  return { Authorization: 'Bearer ' + (await response.json()).idToken };
}

test('administrators can delete records for good, and what is still in use is protected', async ({ request }) => {
  const admin = await login(request, 'admin');
  const others = { hr: await login(request, 'hr'), payroll: await login(request, 'payroll'), field: await login(request, 'field') };
  const suffix = randomUUID().slice(0, 8);
  const remove = (type: string, id: string, headers = admin) => request.post('/api/delete', { headers, data: { type, id } });
  const exists = async (path: string) => (await request.get(path, { headers: admin })).ok();
  async function add(module: string, data: object) {
    const response = await request.post('/api/modules/' + module, { headers: admin, data });
    expect(response.status(), await response.text()).toBe(201);
    return response.json() as Promise<{ id: string }>;
  }
  async function newEmployee(code: string) {
    const response = await request.post('/api/employees', { headers: admin, data: {
      code, name: 'Sample ' + code.slice(5).toLowerCase(), title: 'Operations Associate', department: 'Operations', manager: 'Sample manager',
      location: 'Srinagar', project: 'Unassigned', joiningDate: '2026-11-01', status: 'Active',
      compensation: { model: 'fixed', base: 2400000, housing: 600000, allowances: 100000 },
    } });
    expect(response.status(), await response.text()).toBe(201);
  }

  // Only administrators; unknown records and unknown kinds are refused.
  const draft = await (await request.post('/api/offers', { headers: admin, data: { employeeId: 'DEMO-001', letterDate: '2026-12-01' } })).json() as { id: string };
  for (const headers of Object.values(others)) expect((await remove('offers', draft.id, headers)).status()).toBe(403);
  expect((await request.post('/api/delete', { headers: admin, data: { type: 'unknown', id: draft.id } })).status()).toBe(400);
  expect((await remove('offers', 'no-such-offer')).status()).toBe(404);
  expect((await request.post('/api/delete', { data: { type: 'offers', id: draft.id } })).status()).toBe(401);
  expect(await exists(`/api/offers/${draft.id}/record`)).toBe(true);

  // Drafts use Discard. Permanent deletion is reserved for voided offers.
  expect((await remove('offers', draft.id)).status()).toBe(409);
  const done = await request.post(`/api/offers/${draft.id}/revision`, { headers: admin, data: { action: 'discard', reason: 'Test cleanup' } });
  expect(done.ok(), await done.text()).toBe(true);
  expect(await done.json()).toMatchObject({ discarded: true, id: draft.id });
  expect(await exists(`/api/offers/${draft.id}/record`)).toBe(false);
  expect((await remove('offers', draft.id)).status()).toBe(404);

  // A project in use cannot be deleted; once nobody uses it, it can.
  const fields = { title: 'Merchant pilot ' + suffix, client: 'Sample client', territory: 'Srinagar', manager: 'Sample manager', startsOn: '2026-11-01', endsOn: '2027-01-31', stage: 'Active', notes: '' };
  const projectRecord = await add('projects', fields);
  const governmentRecord = await add('government', { ...fields, title: 'MSME program ' + suffix });
  const code = 'TEST-' + suffix.toUpperCase();
  await newEmployee(code);
  expect((await request.post(`/api/modules/projects/${projectRecord.id}/assign`, { headers: admin, data: { employeeId: code } })).ok()).toBe(true);
  const blocked = await remove('projects', projectRecord.id);
  expect(blocked.status()).toBe(409);
  expect((await blocked.json()).error).toMatch(/1 employee/);

  // The employee cascade also removes their linked agreement.
  const agreement = await add('agreements', { employeeId: code, projectId: projectRecord.id, date: '2026-12-01', position: 'Project Manager',
    baseline: 10000, multiplier: 2, monthlyBase: 0, profitShare: 20, fallback: 0, privateRate: 0, governmentRate: 0, recruitmentScope: 'both' });
  expect(await exists(`/api/modules/agreements/${agreement.id}/record`)).toBe(true);

  // Voided offers can be permanently removed.
  const offers = await (await request.get('/api/offers?q=' + code, { headers: admin })).json() as { items: { id: string; employee: { id: string } }[] };
  const offer = offers.items.find(item => item.employee.id === code)!;
  for (const action of ['submit', 'approve', 'issue']) {
    const step = await request.post(`/api/offers/${offer.id}/action`, { headers: admin, data: { action } });
    expect(step.ok(), await step.text()).toBe(true);
  }
  expect((await request.get(`/api/offers/${offer.id}/pdf`, { headers: admin })).ok()).toBe(true);
  expect((await remove('offers', offer.id)).status()).toBe(409);
  const voided = await request.post(`/api/offers/${offer.id}/revision`, { headers: admin, data: { action: 'void', reason: 'Test cleanup' } });
  expect(voided.ok(), await voided.text()).toBe(true);
  expect((await remove('offers', offer.id)).ok()).toBe(true);
  const period = String(2070 + parseInt(suffix.slice(0, 5), 16) % 7000) + '-11';
  const payslip = await add('payslips', { employeeId: code, period, workDays: 26, presentHalfDays: 40, achieved: 10000, deductions: 0, notes: '', attendanceSource: 'manual' });
  const perf = await add('performance', { employeeId: code, projectId: projectRecord.id, period, target: 10, completed: 8, notes: '' });
  const gone = await remove('employees', code);
  expect(gone.ok(), await gone.text()).toBe(true);
  expect((await gone.json()).removedRecords).toBeGreaterThanOrEqual(3);
  expect(await exists('/api/employees/' + code)).toBe(false);
  expect(await exists(`/api/offers/${offer.id}/record`)).toBe(false);
  expect(await exists(`/api/offers/${offer.id}/pdf`)).toBe(false);
  expect(await exists(`/api/modules/payslips/${payslip.id}/record`)).toBe(false);
  expect((await request.get(`/api/modules/performance?states=submitted`, { headers: admin })).ok()).toBe(true);
  expect((await remove('performance', perf.id)).status()).toBe(404);
  expect((await remove('employees', code)).status()).toBe(404);

  // Now the project is free to delete; so is a government project.
  expect((await remove('projects', projectRecord.id)).ok()).toBe(true);
  expect(await exists(`/api/modules/projects/${projectRecord.id}/record`)).toBe(false);
  expect((await remove('government', governmentRecord.id)).ok()).toBe(true);

  // Deleting a field account removes its portal access record too.
  const second = await add('projects', { ...fields, title: 'Merchant pilot ' + randomUUID().slice(0, 8) });
  const account = await add('credentials', { title: 'Sample field leader', email: `leader-${suffix}@example.test`, position: 'Team Leader', projectId: second.id });
  const staffBefore = await (await request.get('/api/system/backup?collection=portalStaff', { headers: admin })).json() as { items: { id: string }[] };
  expect(staffBefore.items.some(item => item.id === account.id)).toBe(true);
  expect((await remove('projects', second.id)).status()).toBe(409);
  expect((await remove('credentials', account.id)).ok()).toBe(true);
  const staffAfter = await (await request.get('/api/system/backup?collection=portalStaff', { headers: admin })).json() as { items: { id: string }[] };
  expect(staffAfter.items.some(item => item.id === account.id)).toBe(false);
  expect((await remove('projects', second.id)).ok()).toBe(true);

  // The Activity log keeps who deleted what, but not the deleted content.
  const audit = await (await request.get('/api/system/audit', { headers: admin })).json() as { items: { action: string; recordId: string }[] };
  expect(audit.items.some(item => item.action === 'delete-offers' && item.recordId === offer.id)).toBe(true);
});

test('a payslip in a locked payroll period cannot be deleted, an unlocked one can', async ({ request }) => {
  const admin = await login(request, 'admin');
  const suffix = randomUUID().slice(0, 8);
  const code = 'TEST-' + suffix.toUpperCase();
  const created = await request.post('/api/employees', { headers: admin, data: {
    code, name: 'Sample ' + suffix, title: 'Operations Associate', department: 'Operations', manager: 'Sample manager',
    location: 'Srinagar', project: 'Unassigned', joiningDate: '2026-11-01', status: 'Active',
    compensation: { model: 'fixed', base: 2400000, housing: 600000, allowances: 100000 },
  } });
  expect(created.status()).toBe(201);
  const period = String(2070 + parseInt(suffix.slice(0, 5), 16) % 7000) + '-11';
  const make = async () => (await (await request.post('/api/modules/payslips', { headers: admin, data: { employeeId: code, period, workDays: 26, presentHalfDays: 40, achieved: 10000, deductions: 0, notes: '', attendanceSource: 'manual' } })).json()) as { id: string };
  const slip = await make();
  for (const action of ['submit', 'approve']) expect((await request.post(`/api/modules/payslips/${slip.id}/action`, { headers: admin, data: { action } })).ok()).toBe(true);
  expect((await request.post('/api/payroll-runs/' + period, { headers: admin })).ok()).toBe(true);
  const refused = await request.post('/api/delete', { headers: admin, data: { type: 'payslips', id: slip.id } });
  expect(refused.status()).toBe(409);
  expect((await refused.json()).error).toMatch(/locked payroll period/);
  expect((await request.post('/api/delete', { headers: admin, data: { type: 'employees', id: code } })).status()).toBe(409);
  expect((await request.get(`/api/modules/payslips/${slip.id}/record`, { headers: admin })).ok()).toBe(true);

  // A payslip in a period that is still open can be deleted.
  const openPeriod = period.slice(0, 4) + '-10';
  const open = await (await request.post('/api/modules/payslips', { headers: admin, data: { employeeId: code, period: openPeriod, workDays: 26, presentHalfDays: 40, achieved: 10000, deductions: 0, notes: '', attendanceSource: 'manual' } })).json() as { id: string };
  const removed = await request.post('/api/delete', { headers: admin, data: { type: 'payslips', id: open.id } });
  expect(removed.ok(), await removed.text()).toBe(true);
  expect((await request.get(`/api/modules/payslips/${open.id}/record`, { headers: admin })).status()).toBe(404);
});

test('an archived project can be found, restored, or deleted for good', async ({ request }) => {
  const admin = await login(request, 'admin');
  const hr = await login(request, 'hr');
  // Not named like the test fixtures, which the local demo hides from every list.
  const title = 'Archive probe ' + randomUUID().slice(0, 8);
  const created = await request.post('/api/modules/projects', { headers: admin, data: { title, client: 'Probe client', territory: 'Srinagar', manager: 'Probe manager', startsOn: '2026-11-01', endsOn: '2027-01-31', stage: 'Active', notes: '' } });
  const { id } = await created.json() as { id: string };
  const titles = async (query = '') => ((await (await request.get('/api/modules/projects' + query, { headers: admin })).json()) as { items: { title: string }[] }).items.map(item => item.title);
  const act = (action: string, headers = admin) => request.post(`/api/modules/projects/${id}/action`, { headers, data: { action } });

  expect(await titles()).toContain(title);
  expect((await act('archive-project', hr)).status()).toBe(403);
  expect((await act('archive-project')).ok()).toBe(true);
  expect(await titles()).not.toContain(title);                 // gone from Active projects
  expect(await titles('?states=inactive')).toContain(title);   // listed under Archived projects
  expect((await act('restore-project', hr)).status()).toBe(403);
  expect((await act('restore-project')).ok()).toBe(true);
  expect(await titles()).toContain(title);                     // back in Active projects
  expect(await titles('?states=inactive')).not.toContain(title);
  expect((await act('restore-project')).status()).toBe(409);   // it is not archived any more

  expect((await act('archive-project')).ok()).toBe(true);
  const gone = await request.post('/api/delete', { headers: admin, data: { type: 'projects', id } });
  expect(gone.ok(), await gone.text()).toBe(true);
  expect(await titles('?states=inactive')).not.toContain(title);
  expect(await titles()).not.toContain(title);
});
