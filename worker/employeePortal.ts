import { attendanceElapsedMinutes, attendanceWorkLocations, type ModuleRecord } from '../shared/modules';
import type { EmployeeAttendanceDay } from '../shared/employeePortal';
import { recordAttendanceClock } from './modules';
import { heldSections } from './features';
import { z } from 'zod';
import { businessDate, identifier, type Employee, type Staff } from '../shared/domain';
import { employeePasswordSetup } from './credentials';
import { database, WriteConflict } from './database';
import { employeeCollection } from './employees';
import { employeePortalEnabled, type Env } from './environment';
import { body, HttpError, json } from './http';
import { audit } from './offers';
import { authenticatedUid } from './staff';

export const employeeAccessCollection = 'portalEmployeeAccess';
type Account = { employeeId: string; email: string; state: 'invited' | 'active' | 'disabled' };
const normalizeEmail = (email?: string) => email?.trim().toLowerCase();

export async function employeeUid(employeeId: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(employeeId));
  return 'employee-' + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function employeeAccess(request: Request, env: Env, staff: Staff, rawId: string) {
  if (!employeePortalEnabled(env)) throw new HttpError(404, 'Employee access is unavailable.');
  if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can manage employee access.');
  const id = identifier.parse(rawId);
  const db = database(env);
  const uid = await employeeUid(id);
  const [employee, account] = await Promise.all([
    db.get<Employee>(employeeCollection, id), db.get<Account>(employeeAccessCollection, uid),
  ]);
  if (!employee) throw new HttpError(404, 'Employee was not found.');
  const status = account ? { state: account.data.state, email: account.data.email } : { state: 'not-invited' };
  if (request.method === 'GET') return json(status);
  if (request.method !== 'POST') throw new HttpError(405, 'This employee access action is unavailable.');
  const { action } = z.object({ action: z.enum(['invite', 'disable']) }).strict().parse(await body(request));
  const guard = db.statement(`SELECT CASE WHEN
    EXISTS(SELECT 1 FROM records WHERE collection = ? AND id = ? AND rev = ?)
    AND EXISTS(SELECT 1 FROM records WHERE collection = 'portalStaff' AND id = ?
      AND json_extract(snapshot, '$.role') = 'admin' AND json_extract(snapshot, '$.active') = 1)
    THEN 1 ELSE json('write-conflict') END`, employeeCollection, id, Number(employee.updateTime), staff.uid);

  if (action === 'disable') {
    if (!account || account.data.state === 'disabled') return json(status);
    await db.commit([
      { collection: employeeAccessCollection, id: uid, updateTime: account.updateTime, data: { ...account.data, state: 'disabled' } },
      audit(staff, 'disable-employee-access', id),
    ], guard);
    return json({ ...status, state: 'disabled' });
  }

  if (employee.data.status === 'Inactive') throw new HttpError(409, 'Activate the employee record before inviting them.');
  const email = normalizeEmail(employee.data.email);
  if (!z.email().max(254).safeParse(email).success || !email) {
    throw new HttpError(409, 'Save a valid work email on the employee profile first.');
  }
  if (account && (account.data.state !== 'invited' || account.data.email !== email)) {
    throw new HttpError(409, 'This employee already has a portal account. Use password recovery for active accounts.');
  }
  const invitationCode = await employeePasswordSetup(env, email, employee.data.name, uid);
  const invited: Account = { employeeId: id, email, state: 'invited' };
  await db.commit([
    { collection: employeeAccessCollection, id: uid, updateTime: account?.updateTime, data: invited },
    audit(staff, 'invite-employee', id),
  ], guard);
  return json({ state: invited.state, email, invitationCode }, 201);
}

export async function employeePortal(request: Request, env: Env, url: URL) {
  if (!employeePortalEnabled(env)) throw new HttpError(404, 'The employee portal is unavailable.');
  const attendance = url.pathname.endsWith('/attendance');
  if (request.method !== 'GET' && !(attendance && request.method === 'POST')) throw new HttpError(405, 'This employee portal action is unavailable.');
  const uid = await authenticatedUid(request, env);
  const denied = () => new HttpError(403, 'An active employee portal account is required.');
  if (!uid?.startsWith('employee-')) throw denied();
  const db = database(env);
  const account = await db.get<Account>(employeeAccessCollection, uid);
  if (!account || account.data.state === 'disabled') throw denied();
  const employee = await db.get<Employee>(employeeCollection, account.data.employeeId);
  if (!employee || employee.data.status === 'Inactive' || normalizeEmail(employee.data.email) !== account.data.email) throw denied();
  if (account.data.state === 'invited') {
    try {
      await db.commit([{
        collection: employeeAccessCollection, id: uid, updateTime: account.updateTime, data: { ...account.data, state: 'active' },
      }], db.statement(`SELECT CASE WHEN EXISTS(SELECT 1 FROM records WHERE collection = ?
        AND id = ? AND rev = ?) THEN 1 ELSE json('write-conflict') END`, employeeCollection, employee.data.id, Number(employee.updateTime)));
    } catch (error) {
      if (!(error instanceof WriteConflict)) throw error;
      // A concurrent first sign-in can activate the account while this request is in flight.
      const latest = await db.get<Account>(employeeAccessCollection, uid);
      const current = await db.get<Employee>(employeeCollection, employee.data.id);
      if (latest?.data.state !== 'active' || current?.updateTime !== employee.updateTime) throw denied();
    }
  }
  if (!attendance) {
    const { code, name, title, department, manager, project, location, joiningDate, status } = employee.data;
    return json({ code, name, title, department, manager, project, location, joiningDate, status });
  }
  if (heldSections(env).includes('attendance')) throw new HttpError(403, 'Attendance is not available yet.');
  if (request.method === 'POST') {
    const command = z.discriminatedUnion('action', [
      z.object({ action: z.literal('check-in'), workLocation: z.enum(attendanceWorkLocations) }).strict(),
      z.object({ action: z.literal('check-out') }).strict(),
    ]).parse(await body(request));
    const { action } = command;
    const guard = db.statement(`SELECT CASE WHEN
      EXISTS(SELECT 1 FROM records WHERE collection = ? AND id = ? AND rev = ?)
      AND EXISTS(SELECT 1 FROM records WHERE collection = ? AND id = ?
        AND json_extract(snapshot, '$.state') = 'active')
      THEN 1 ELSE json('write-conflict') END`,
      employeeCollection, employee.data.id, Number(employee.updateTime), employeeAccessCollection, uid);
    if (action === 'check-in' && employee.data.status !== 'Active') throw new HttpError(409, 'Check-in is available when your employment status is active.');
    const result = await recordAttendanceClock(db, uid, employee.data.id, action, guard,
      action === 'check-in' ? command.workLocation : undefined);
    return json({ saved: true }, result.status);
  }
  const today = businessDate();
  const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(url.searchParams.get('month') ?? today.slice(0, 7));
  const rows = await env.DB.prepare(`SELECT snapshot FROM records WHERE collection = 'portal_attendance' AND attendance_owner = ?
    AND (record_date BETWEEN ? AND ? OR record_date = ? OR json_extract(snapshot, '$.attendanceClockOpen') = 1)
    ORDER BY record_date DESC, sort_at DESC`).bind(employee.data.id, month + '-01', month + '-31', today).all<{ snapshot: string }>();
  const days = (rows.results ?? []).map(row => JSON.parse(row.snapshot) as ModuleRecord<'attendance'>)
    .filter(record => !record.localReference && record.input.employeeId === employee.data.id)
    .map((record): EmployeeAttendanceDay => {
      const elapsed = attendanceElapsedMinutes(record.input);
      return {
        date: record.input.date, status: record.input.attendance, checkIn: record.input.checkIn, checkOut: record.input.checkOut,
        checkOutDate: record.input.checkOutDate, workLocation: record.input.workLocation, open: Boolean(record.attendanceClockOpen),
        minutes: elapsed === undefined ? undefined : Math.max(0, elapsed - (record.input.unpaidBreakMinutes ?? 0)),
        review: record.state === 'accepted' ? 'Approved' : record.state === 'correction' ? 'Correction requested' : 'Pending review',
      };
    });
  return json({ today, month, assigned: Boolean(employee.data.projectId && employee.data.status === 'Active'),
    days: days.filter(day => day.date.startsWith(month)), current: days.find(day => day.open) ?? days.find(day => day.date === today) });
}
