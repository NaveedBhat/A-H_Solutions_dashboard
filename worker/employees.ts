import { z } from 'zod';
import { employeeSchema, identifier, type Employee, type EmploymentChange, type ProjectAssignment, type Staff } from '../shared/domain';
import type { ModuleRecord } from '../shared/modules';
import type { Env } from './environment';
import { database, WriteConflict } from './database';
import { body, HttpError, json } from './http';
import { audit } from './offers';
import { describeChanges } from './auditPolicy';

export const employeeCollection = 'portalEmployees';

export function employmentEntry(staff: Staff, after: Employee, before?: Employee) {
  const id = crypto.randomUUID();
  const data: EmploymentChange = { id, employeeId: after.id, changedAt: new Date().toISOString(), changedBy: staff.uid, after, ...(before ? { before } : {}) };
  return { collection: 'portalEmployment', id, data };
}

const updateSchema = employeeSchema.omit({ code: true, projectId: true, project: true }).extend({
  revision: z.uuid().nullable(),
});

export async function employeeProfile(request: Request, env: Env, staff: Staff, rawId: string) {
  const db = database(env);
  const id = identifier.parse(rawId);
  const stored = await db.get<Employee>(employeeCollection, id);
  if (!stored) throw new HttpError(404, 'Employee was not found.');
  if (request.method === 'POST') {
    const { revision, ...fields } = updateSchema.parse(await body(request));
    if ((stored.data.revision ?? null) !== revision) throw new WriteConflict();
    const employee = { ...stored.data, ...fields, revision: crypto.randomUUID() };
    await db.commit([
      { collection: employeeCollection, id, updateTime: stored.updateTime, data: employee },
      employmentEntry(staff, employee, stored.data), audit(staff, 'edit-employee', id, describeChanges(stored.data, employee)),
    ]);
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
