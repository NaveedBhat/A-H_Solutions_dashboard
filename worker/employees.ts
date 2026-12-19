import { z } from 'zod';
import { employeeSchema, identifier, type Employee, type EmploymentChange, type ProjectAssignment, type Staff } from '../shared/domain';
import type { ModuleRecord } from '../shared/modules';
import type { Env } from './environment';
import { database, WriteConflict, type Database } from './database';
import { body, HttpError, json } from './http';
import { audit } from './offers';
import { describeChanges } from './auditPolicy';

export const employeeCollection = 'portalEmployees';

const employeeCodeFilter = `collection = ? AND upper(json_extract(snapshot, '$.code')) = ? AND id <> ?`;

export async function employeeCodeInUse(db: Database, code: string, exclude = '') {
  return Boolean(await db.statement(`SELECT 1 FROM records WHERE ${employeeCodeFilter} LIMIT 1`,
    employeeCollection, code.toUpperCase(), exclude).first());
}

export function guardEmployeeCode(db: Database, code: string, exclude = '') {
  return db.statement(`SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM records WHERE ${employeeCodeFilter})
    THEN 1 ELSE json('write-conflict') END`, employeeCollection, code.toUpperCase(), exclude);
}

export async function nextEmployeeCode(db: Database) {
  const next = await db.firstAvailableNumber("SELECT json_extract(snapshot, '$.code') AS value FROM records WHERE collection = ?",
    'AH-EMP-', employeeCollection);
  return 'AH-EMP-' + String(next).padStart(3, '0');
}

export async function employeeRecordId(db: Database, code: string) {
  // A renamed employee can still have their former code as its internal key.
  return await db.get(employeeCollection, code) ? crypto.randomUUID() : code;
}

export function employmentEntry(staff: Staff, after: Employee, before?: Employee) {
  const id = crypto.randomUUID();
  const data: EmploymentChange = { id, employeeId: after.id, changedAt: new Date().toISOString(), changedBy: staff.uid, after, ...(before ? { before } : {}) };
  return { collection: 'portalEmployment', id, data };
}

const updateSchema = employeeSchema.omit({ projectId: true, project: true }).extend({
  code: identifier.optional(),
  revision: z.uuid().nullable(),
  manualEngagementPay: employeeSchema.shape.manualEngagementPay.nullable(),
});

export async function employeeProfile(request: Request, env: Env, staff: Staff, rawId: string) {
  const db = database(env);
  const id = identifier.parse(rawId);
  const stored = await db.get<Employee>(employeeCollection, id);
  if (!stored) throw new HttpError(404, 'Employee was not found.');
  if (request.method === 'POST') {
    const { revision, manualEngagementPay, code, ...fields } = updateSchema.parse(await body(request));
    if ((stored.data.revision ?? null) !== revision) throw new WriteConflict();
    const employee: Employee = {
      ...stored.data, ...fields, code: code?.toUpperCase() ?? stored.data.code, revision: crypto.randomUUID(),
      manualEngagementPay: manualEngagementPay === undefined ? stored.data.manualEngagementPay : manualEngagementPay ?? undefined,
    };
    if (employee.manualEngagementPay) employee.compensation = { model: 'fixed', base: 0, housing: 0, allowances: 0 };
    const changedCode = employee.code !== stored.data.code;
    try {
      await db.commit([
        { collection: employeeCollection, id, updateTime: stored.updateTime, data: employee },
        employmentEntry(staff, employee, stored.data), audit(staff, 'edit-employee', id, describeChanges(stored.data, employee)),
      ], changedCode ? guardEmployeeCode(db, employee.code, id) : undefined);
    } catch (error) {
      if (changedCode && error instanceof WriteConflict && await employeeCodeInUse(db, employee.code, id)) {
        throw new HttpError(409, 'This Employee ID is already in use. Enter a different ID.');
      }
      throw error;
    }
    return json(employee);
  }
  if (request.method !== 'GET') throw new HttpError(405, 'Method is unavailable.');
  const [changes, assignments, attendance] = await Promise.all([
    db.query<EmploymentChange>('portalEmployment', 'employeeOwner', [id]),
    db.query<ProjectAssignment>('portalAssignments', 'employeeOwner', [id]),
    db.query<ModuleRecord<'attendance'>>('portal_attendance', 'attendanceOwner', [id]),
  ]);
  return json({
    employee: stored.data, changes: changes.sort((a, b) => b.changedAt.localeCompare(a.changedAt)),
    assignments: assignments.sort((a, b) => b.assignedAt.localeCompare(a.assignedAt)),
    attendance: attendance.sort((a, b) => b.input.date.localeCompare(a.input.date)),
  });
}
