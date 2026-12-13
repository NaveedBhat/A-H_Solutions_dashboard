import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';

const emulator = 'http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1';
async function login(request: APIRequestContext, account: string) {
  const response = await request.post(`${emulator}/accounts:signInWithPassword?key=local-emulator`,
    { data: { email: account + '@example.test', password: 'LocalPreview26!', returnSecureToken: true } });
  expect(response.ok()).toBe(true);
  return { Authorization: 'Bearer ' + (await response.json()).idToken };
}
type Entry = { id: string; actor: string; action: string; recordId: string; at: string; detail?: string };

test('the Activity log keeps meaningful events with a note and skips routine work', async ({ request }) => {
  const admin = await login(request, 'admin'), hr = await login(request, 'hr');
  const recent = async () => ((await (await request.get('/api/system/audit', { headers: admin })).json()) as { items: Entry[] }).items;
  const suffix = randomUUID().slice(0, 8);
  const code = 'TEST-' + suffix.toUpperCase();
  const person = { code, name: 'Sample ' + suffix, title: 'Operations Associate', department: 'Operations', manager: 'Sample manager', location: 'Srinagar',
    project: 'Unassigned', joiningDate: '2026-11-01', status: 'Active', phone: '9000011111', compensation: { model: 'fixed', base: 2400000, housing: 600000, allowances: 100000 } };

  // Only administrators can read it.
  expect((await request.get('/api/system/audit', { headers: hr })).status()).toBe(403);
  const first = await (await request.get('/api/system/audit', { headers: admin })).json() as { items: Entry[]; summary: { total: number; oldest: string; keepDays: number } };
  expect(first.summary.total).toBeGreaterThan(0);
  expect(first.summary.keepDays).toBe(30);

  // Adding and editing people is logged; an edit says what changed but never copies contact or pay details.
  expect((await request.post('/api/employees', { headers: admin, data: person })).status()).toBe(201);
  const current = await (await request.get('/api/employees/' + code, { headers: admin })).json() as { employee: Record<string, unknown> };
  const edited = await request.post('/api/employees/' + code, { headers: admin, data: { ...current.employee, title: 'Senior Operations Associate', phone: '9000022222', code: undefined, id: undefined, projectId: undefined, project: undefined } });
  expect(edited.ok(), await edited.text()).toBe(true);
  const entries = await recent();
  const edit = entries.find(entry => entry.action === 'edit-employee' && entry.recordId === code)!;
  expect(edit.detail).toContain('title: Operations Associate → Senior Operations Associate');
  expect(edit.detail).toContain('phone');
  expect(edit.detail).not.toContain('9000022222');
  expect(entries.some(entry => entry.action === 'add-employee' && entry.recordId === code)).toBe(true);

  // Routine check-ins and check-outs leave no entry (they are on the attendance record itself).
  const project = await (await request.post('/api/modules/projects', { headers: admin, data: { title: 'Merchant pilot ' + suffix, client: 'Sample client', territory: 'Srinagar', manager: 'Sample manager', startsOn: '2026-11-01', endsOn: '2027-01-31', stage: 'Active', notes: '' } })).json() as { id: string };
  expect((await request.post(`/api/modules/projects/${project.id}/assign`, { headers: admin, data: { employeeId: code } })).ok()).toBe(true);
  const before = (await recent()).length;
  const clockIn = await request.post('/api/modules/attendance/clock', { headers: admin, data: { employeeId: code, action: 'check-in' } });
  expect(clockIn.status(), await clockIn.text()).toBe(201);
  const attendance = await clockIn.json() as { id: string };
  expect((await request.post('/api/modules/attendance/clock', { headers: admin, data: { employeeId: code, action: 'check-out' } })).ok()).toBe(true);
  expect((await recent()).some(entry => entry.action.startsWith('attendance:check') && entry.recordId === attendance.id)).toBe(false);
  expect((await recent()).length).toBeGreaterThanOrEqual(before);

  // A deletion is logged with what was deleted.
  expect((await request.post('/api/delete', { headers: admin, data: { type: 'employees', id: code } })).ok()).toBe(true);
  const deleted = (await recent()).find(entry => entry.action === 'delete-employees' && entry.recordId === code)!;
  expect(deleted.detail).toContain(person.name);
  const backup = await (await request.get('/api/system/backup?collection=portalAudit', { headers: admin })).json() as { items: { id: string; data: { action: string; recordId: string } }[] };
  expect(backup.items[0]!.id).toMatch(/^\d+$/);
  expect((await request.post('/api/delete', { headers: admin, data: { type: 'projects', id: project.id } })).ok()).toBe(true);

  // The clean-up is automatic (daily, and whenever the log is opened); there is no manual endpoint to call any more.
  expect((await request.post('/api/system/audit-prune', { headers: admin, data: { preview: true } })).status()).toBe(404);
  // Entries from the last minutes are far inside the 30 days, so nothing recent is ever removed.
  const after = await (await request.get('/api/system/audit', { headers: admin })).json() as { summary: { total: number } };
  expect(after.summary.total).toBeGreaterThanOrEqual(first.summary.total);
});
