import { calendarSettingWrite } from './attendanceCalendar';
import { z } from 'zod';
import { canViewLeaveRequests } from '../shared/staffAccess';
import { businessDate, identifier, type Employee, type Staff } from '../shared/domain';
import { defaultLeavePolicy, leaveStatus, leaveTypes, type LeavePolicy, type LeaveRequest } from '../shared/employeeLeave';
import type { OfficeHours } from '../shared/employeePortal';
import { database, type Database } from './database';
import type { Env } from './environment';
import { body, HttpError, json } from './http';
import { audit } from './offers';

const collection = 'portalEmployeeLeave';
const policyId = 'employee-leave-policy';

export async function readLeavePolicy(db: Database) {
  return (await db.get<LeavePolicy>('portalMeta', policyId))?.data ?? defaultLeavePolicy;
}

export async function employeeLeave(request: Request, db: Database, employee: Employee, guard: D1PreparedStatement, uid: string) {
  const today = businessDate();
  const [policy, requests] = await Promise.all([
    readLeavePolicy(db), db.query<LeaveRequest>(collection, 'employeeOwner', [employee.id]),
  ]);
  if (request.method === 'GET') return json({ policy, requests, today });
  const fields = z.object({ date: z.iso.date(), type: z.enum(leaveTypes), reason: z.string().trim().min(1).max(500) }).strict().parse(await body(request));
  if (fields.date < today) throw new HttpError(409, 'Choose today or a future date.');
  const schedule = await db.get<OfficeHours>('portalMeta', 'employee-office-hours');
  const weekday = new Date(fields.date + 'T00:00:00Z').getUTCDay();
  if (!schedule?.data.weekdays.includes(weekday) || policy.holidays.includes(fields.date)) {
    throw new HttpError(409, 'Choose a scheduled workday.');
  }
  const id = employee.id + '_' + fields.date;
  const previous = await db.get<LeaveRequest>(collection, id);
  if (previous && previous.data.state !== 'rejected') throw new HttpError(409, 'You already requested leave for this date.');
  const balanceLimit = fields.type === 'Paid' ? policy.paid : fields.type === 'Sick' ? policy.sick : undefined;
  const year = fields.date.slice(0, 4);
  if (balanceLimit !== undefined && requests.filter(item =>
    item.type === fields.type && item.date.startsWith(year) && item.state !== 'rejected').length >= balanceLimit) {
    throw new HttpError(409, `No ${fields.type.toLowerCase()} leave days are available for ${year}.`);
  }
  // Include pending and auto-approved paid requests in the balance, inside the same write batch.
  const balanceGuard = balanceLimit === undefined ? [] : [db.statement(`SELECT CASE WHEN
    (SELECT COUNT(*) FROM records WHERE collection = ? AND employee_owner = ?
      AND json_extract(snapshot, '$.type') = ? AND json_extract(snapshot, '$.date') LIKE ?
      AND workflow_state != 'rejected') <= ? THEN 1 ELSE json('write-conflict') END`,
    collection, employee.id, fields.type, year + '-%', balanceLimit)];
  const result: LeaveRequest = { ...fields, id, employeeId: employee.id, employeeName: employee.name, state: 'pending', updatedAt: new Date().toISOString() };
  await db.commit([{ collection, id, data: result, updateTime: previous?.updateTime }, audit({ uid }, 'request-leave', id)], guard, balanceGuard);
  return json(result, 201);
}

export async function adminLeave(request: Request, env: Env, staff: Staff, policyRoute: boolean) {
  if (staff.role !== 'admin' && (policyRoute || request.method !== 'GET' || !canViewLeaveRequests(staff.role))) {
    throw new HttpError(403, 'This leave action is restricted.');
  }
  const db = database(env);
  const guard = db.statement(`SELECT CASE WHEN EXISTS(SELECT 1 FROM records WHERE collection = 'portalStaff' AND id = ?
    AND json_extract(snapshot, '$.role') = 'admin' AND json_extract(snapshot, '$.active') = 1)
    THEN 1 ELSE json('write-conflict') END`, staff.uid);
  if (policyRoute) {
    if (request.method === 'GET') return json(await readLeavePolicy(db));
    const policy = z.object({ paid: z.number().int().min(0).max(365), sick: z.number().int().min(0).max(365), holidays: z.array(z.iso.date()).max(366) }).strict().parse(await body(request));
    const previous = await db.get<LeavePolicy>('portalMeta', policyId);
    const saved = { ...policy, holidays: [...new Set(policy.holidays)].sort() };
    const before = previous?.data ?? defaultLeavePolicy;
    const holidayHistory = before.holidays.join(',') !== saved.holidays.join(',')
      ? [await calendarSettingWrite(db, policyId, before, saved)] : [];
    await db.commit([{ collection: 'portalMeta', id: policyId, data: saved, updateTime: previous?.updateTime },
      ...holidayHistory, audit(staff, 'set-leave-policy', policyId)], guard);
    return json(await readLeavePolicy(db));
  }
  const today = businessDate();
  if (request.method === 'GET') return json({ today, ...(await db.list<LeaveRequest>(collection, new URL(request.url).searchParams.get('cursor'))) });
  const update = z.object({ id: z.string().max(125), state: z.enum(['approved', 'rejected']), decision: z.string().trim().max(500) }).strict().parse(await body(request));
  const previous = await db.get<LeaveRequest>(collection, update.id);
  if (!previous || !identifier.safeParse(previous.data.employeeId).success) throw new HttpError(404, 'Leave request was not found.');
  if (leaveStatus(previous.data, today) !== 'pending') throw new HttpError(409, 'This leave request already has a decision.');
  if (update.state === 'rejected' && !update.decision) throw new HttpError(400, 'Enter a reason for declining the request.');
  const result = { ...previous.data, state: update.state, decision: update.decision, updatedAt: new Date().toISOString() };
  await db.commit([{ collection, id: update.id, data: result, updateTime: previous.updateTime }, audit(staff, update.state + '-leave', update.id)], guard);
  return json(result);
}
