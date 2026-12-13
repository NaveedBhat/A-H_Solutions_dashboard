import { submitProfileCorrection } from './profileCorrections';
import { attendanceCalendar, calendarSettingWrite } from './attendanceCalendar';
import { employeeLeave, readLeavePolicy } from './employeeLeave';
import { nextOfficeCheckIn, upcomingOfficeWindow } from '../shared/officeClock';
import { attendanceWorkedMinutes, attendanceWorkLocations, type ModuleRecord } from '../shared/modules';
import { defaultEmployeeBreakPolicy, employeeMealDurations, employeePresenceDurations, type EmployeeBreakPolicy, type EmployeeAttendance, type EmployeeAttendanceDay, type EmployeePresence, type OfficeHours } from '../shared/employeePortal';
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

const officeHoursId = 'employee-office-hours';
const breakPolicyId = 'employee-break-policy';
const breakPolicySchema = z.object({ mealMinutes: z.literal(employeeMealDurations), shortMinutes: z.literal(employeePresenceDurations) }).strict();
const officeTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const officeHoursSchema = z.object({
  start: officeTime, end: officeTime, weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
}).strict().refine(value => value.end > value.start, { message: 'Office hours must end after they start.' })
  .refine(value => new Set(value.weekdays).size === value.weekdays.length, { message: 'Choose each workday once.' });

export async function employeeSettingsApi(request: Request, env: Env, staff: Staff, setting: 'office-hours' | 'break-policy') {
  if (!employeePortalEnabled(env)) throw new HttpError(404, 'Employee portal settings are unavailable.');
  if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can manage employee portal settings.');
  const db = database(env);
  const isOfficeHours = setting === 'office-hours';
  const id = isOfficeHours ? officeHoursId : breakPolicyId;
  const stored = await db.get<OfficeHours | EmployeeBreakPolicy>('portalMeta', id);
  if (request.method === 'GET') return json(stored?.data ?? (isOfficeHours ? null : defaultEmployeeBreakPolicy));
  if (request.method !== 'POST') throw new HttpError(405, 'This settings action is unavailable.');
  const value = (isOfficeHours ? officeHoursSchema : breakPolicySchema).parse(await body(request));
  const guard = db.statement(`SELECT CASE WHEN EXISTS(SELECT 1 FROM records WHERE collection = 'portalStaff' AND id = ?
    AND json_extract(snapshot, '$.role') = 'admin' AND json_extract(snapshot, '$.active') = 1)
    THEN 1 ELSE json('write-conflict') END`, staff.uid);
  await db.commit([
    { collection: 'portalMeta', id, updateTime: stored?.updateTime, data: value },
    ...(isOfficeHours ? [await calendarSettingWrite(db, id, (stored?.data as OfficeHours | undefined) ?? null, value as OfficeHours)] : []),
    audit(staff, 'set-' + setting, id),
  ], guard);
  return json(value);
}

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

async function nextCheckIn(env: Env, employeeId: string, schedule: OfficeHours | null): Promise<EmployeeAttendance['checkInLock']> {
  const last = await env.DB.prepare(`SELECT COALESCE(json_extract(snapshot, '$.input.checkOutDate'), record_date) AS day,
    json_extract(snapshot, '$.input.checkOut') AS time, record_date AS shiftDate
    FROM records WHERE collection = 'portal_attendance' AND attendance_owner = ?
      AND json_type(snapshot, '$.input.checkOut') = 'text'
      AND COALESCE(json_extract(snapshot, '$.localReference'), 0) = 0
      AND COALESCE(json_extract(snapshot, '$.attendanceClockOpen'), 0) = 0
    ORDER BY day DESC, time DESC LIMIT 1`).bind(employeeId).first<{ day: string; time: string; shiftDate: string }>();
  if (!last) return undefined;
  const checkedOutAt = Date.parse(last.day + 'T' + last.time + ':00+05:30');
  if (!Number.isFinite(checkedOutAt)) return undefined;
  const finalDay = last.shiftDate > last.day ? last.shiftDate : last.day;
  return { checkedOutAt, opensAt: nextOfficeCheckIn(schedule, finalDay) };
}

async function closeDueEmployeeShift(env: Env, employeeId: string) {
  try {
    await recordAttendanceClock(database(env), 'system', employeeId, 'check-out', undefined, undefined, undefined, true);
  } catch (error) {
    // A manual checkout or another Worker invocation can close the same shift first.
    if (!(error instanceof HttpError && error.status === 409)) throw error;
  }
}

export async function closeDueEmployeeShifts(env: Env) {
  if (!employeePortalEnabled(env)) return;
  const due = await env.DB.prepare(`SELECT id FROM records WHERE collection = 'portalAttendanceClocks'
    AND json_extract(snapshot, '$.endsAt') <= ? ORDER BY json_extract(snapshot, '$.endsAt') LIMIT 50`)
    .bind(Date.now()).all<{ id: string }>();
  const rows = due.results ?? [];
  for (let offset = 0; offset < rows.length; offset += 10) {
    await Promise.all(rows.slice(offset, offset + 10).map(row => closeDueEmployeeShift(env, row.id)));
  }
}

export async function employeePortal(request: Request, env: Env, url: URL) {
  if (!employeePortalEnabled(env)) throw new HttpError(404, 'The employee portal is unavailable.');
  const attendance = url.pathname.endsWith('/attendance');
  const presence = url.pathname.endsWith('/presence');
  const correction = url.pathname.endsWith('/profile-corrections');
  const leave = url.pathname.endsWith('/leave');
  if (correction && request.method !== 'POST') throw new HttpError(405, 'Use POST to submit a profile correction.');
  if (request.method !== 'GET' && !((attendance || presence || leave || correction) && request.method === 'POST')) throw new HttpError(405, 'This employee portal action is unavailable.');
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
  if (!attendance && !presence && !leave && !correction) {
    const { code, name, title, department, manager, project, location, joiningDate, status } = employee.data;
    return json({ code, name, title, department, manager, project, location, joiningDate, status, email: employee.data.email });
  }
  const guard = db.statement(`SELECT CASE WHEN
      EXISTS(SELECT 1 FROM records WHERE collection = ? AND id = ? AND rev = ?)
      AND EXISTS(SELECT 1 FROM records WHERE collection = ? AND id = ?
        AND json_extract(snapshot, '$.state') = 'active')
      THEN 1 ELSE json('write-conflict') END`,
      employeeCollection, employee.data.id, Number(employee.updateTime), employeeAccessCollection, uid);
  if (correction) return submitProfileCorrection(request, db, employee.data, guard, uid);
  if (leave) return employeeLeave(request, db, employee.data, guard, uid);
  if (presence) {
    const collection = 'portalEmployeePresence';
    const [stored, configured] = await Promise.all([
      db.get<EmployeePresence>(collection, uid), db.get<EmployeeBreakPolicy>('portalMeta', breakPolicyId),
    ]);
    const breakPolicy = configured?.data ?? defaultEmployeeBreakPolicy;
    if (request.method === 'GET') {
      const status = stored?.data;
      const current = status && ['meal', 'break'].includes(status.mode) && status.endsAt && Date.parse(status.endsAt) > Date.now()
        ? status : { mode: 'available' };
      return json({ ...current, breakPolicy });
    }
    const command = z.discriminatedUnion('mode', [
      z.object({ mode: z.enum(['available', 'meal']) }).strict(),
      z.object({ mode: z.literal('break'), minutes: z.literal(employeePresenceDurations) }).strict(),
    ]).parse(await body(request));
    const minutes = command.mode === 'meal' ? breakPolicy.mealMinutes : 'minutes' in command ? command.minutes : undefined;
    const status: EmployeePresence = { mode: command.mode,
      ...(minutes ? { endsAt: new Date(Date.now() + minutes * 60_000).toISOString() } : {}) };
    await db.commit([{ collection, id: uid, updateTime: stored?.updateTime, data: status }], guard);
    return json({ ...status, breakPolicy });
  }
  if (heldSections(env).includes('attendance')) throw new HttpError(403, 'Attendance is not available yet.');
  if (request.method === 'GET') await closeDueEmployeeShift(env, employee.data.id);
  const officeHours = (await db.get<OfficeHours>('portalMeta', officeHoursId))?.data ?? null;
  let checkInLock = await nextCheckIn(env, employee.data.id, officeHours);
  if (request.method === 'POST') {
    const command = z.discriminatedUnion('action', [
      z.object({ action: z.literal('check-in'), workLocation: z.enum(attendanceWorkLocations) }).strict(),
      z.object({ action: z.literal('check-out') }).strict(),
    ]).parse(await body(request));
    const { action } = command;
    if (action === 'check-in') {
      await closeDueEmployeeShift(env, employee.data.id);
      checkInLock = await nextCheckIn(env, employee.data.id, officeHours);
    }
    const window = officeHours ? upcomingOfficeWindow(officeHours, Date.now()) : undefined;
    if (action === 'check-in' && !window) throw new HttpError(409, 'An administrator must configure office hours before you can check in.');
    const opensAt = Math.max(window?.opensAt ?? 0, checkInLock?.opensAt ?? 0);
    if (action === 'check-in' && employee.data.status !== 'Active') throw new HttpError(409, 'Check-in is available when your employment status is active.');
    if (action === 'check-in' && Date.now() < opensAt) {
      const next = new Intl.DateTimeFormat('en-IN', {
        weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
      }).format(opensAt);
      throw new HttpError(409, `Check-in reopens ${next} IST.`);
    }
    const result = await recordAttendanceClock(db, uid, employee.data.id, action, guard,
      action === 'check-in' ? command.workLocation : undefined, action === 'check-in' ? window : undefined);
    return json({ saved: true }, result.status);
  }
  const serverTime = Date.now();
  const today = businessDate(new Date(serverTime));
  const window = officeHours ? upcomingOfficeWindow(officeHours, serverTime) : undefined;
  const checkInOpensAt = window ? Math.max(window.opensAt, checkInLock?.opensAt ?? 0) : undefined;
  const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(url.searchParams.get('month') ?? today.slice(0, 7));
  const rows = await env.DB.prepare(`SELECT snapshot FROM records WHERE collection = 'portal_attendance' AND attendance_owner = ?
    AND (record_date BETWEEN ? AND ? OR record_date = ? OR json_extract(snapshot, '$.attendanceClockOpen') = 1)
    ORDER BY record_date DESC, sort_at DESC`).bind(employee.data.id, month + '-01', month + '-31', today).all<{ snapshot: string }>();
  const days = (rows.results ?? []).map(row => JSON.parse(row.snapshot) as ModuleRecord<'attendance'>)
    .filter(record => !record.localReference && record.input.employeeId === employee.data.id)
    .map((record): EmployeeAttendanceDay => {
      const minutes = attendanceWorkedMinutes(record.input);
      return {
        date: record.input.date, status: record.input.attendance, checkIn: record.input.checkIn,
        checkInDate: record.input.checkInDate, officeWindow: record.input.officeWindow, checkOut: record.input.checkOut,
        checkOutDate: record.input.checkOutDate, workLocation: record.input.workLocation, unpaidBreakMinutes: record.input.unpaidBreakMinutes, open: Boolean(record.attendanceClockOpen),
        minutes,
        review: record.state === 'accepted' ? 'Approved' : record.state === 'correction' ? 'Correction requested' : 'Pending review',
      };
    });
  const [year, monthNumber] = month.split('-').map(Number);
  const dates = Array.from({ length: new Date(Date.UTC(year, monthNumber, 0)).getUTCDate() },
    (_, index) => month + '-' + String(index + 1).padStart(2, '0'));
  const policy = await readLeavePolicy(db);
  const calendar = await attendanceCalendar(db, dates, officeHours, policy.holidays);
  return json({ today, serverTime, month, officeHours, calendar, checkInLock, checkInOpensAt, checkInClosesAt: window?.endsAt, assigned: Boolean(employee.data.projectId && employee.data.status === 'Active'),
    days: days.filter(day => day.date.startsWith(month)), current: days.find(day => day.open) ?? days.find(day => day.date === today) });
}
