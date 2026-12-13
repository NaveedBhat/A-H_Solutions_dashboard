import { z } from 'zod';
import type { Employee, Staff } from '../shared/domain';
import type { ProfileCorrection } from '../shared/employeePortal';
import { database, type Database } from './database';
import type { Env } from './environment';
import { body, HttpError, json } from './http';
import { audit } from './offers';

const collection = 'portalProfileCorrections';

export async function submitProfileCorrection(request: Request, db: Database, employee: Employee, guard: D1PreparedStatement, uid: string) {
  const { description } = z.object({ description: z.string().trim().min(1).max(500) }).strict().parse(await body(request));
  const now = new Date().toISOString();
  const result: ProfileCorrection = {
    id: crypto.randomUUID(), employeeId: employee.id, employeeName: employee.name, employeeCode: employee.code,
    description, state: 'pending', createdAt: now, updatedAt: now,
  };
  await db.commit([{ collection, id: result.id, data: result }, audit({ uid }, 'request-profile-correction', result.id)], guard);
  return json(result, 201);
}

export async function adminProfileCorrections(request: Request, env: Env, staff: Staff) {
  if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can review profile corrections.');
  const db = database(env);
  if (request.method === 'GET') return json(await db.list<ProfileCorrection>(collection, new URL(request.url).searchParams.get('cursor')));
  if (request.method !== 'POST') throw new HttpError(405, 'This profile correction action is unavailable.');
  const { id } = z.object({ id: z.uuid() }).strict().parse(await body(request));
  const previous = await db.get<ProfileCorrection>(collection, id);
  if (!previous) throw new HttpError(404, 'Profile correction was not found.');
  if (previous.data.state === 'reviewed') return json(previous.data);
  const result: ProfileCorrection = { ...previous.data, state: 'reviewed', updatedAt: new Date().toISOString(), reviewedBy: staff.uid };
  const guard = db.statement(`SELECT CASE WHEN EXISTS(SELECT 1 FROM records WHERE collection = 'portalStaff' AND id = ?
    AND json_extract(snapshot, '$.role') = 'admin' AND json_extract(snapshot, '$.active') = 1)
    THEN 1 ELSE json('write-conflict') END`, staff.uid);
  await db.commit([{ collection, id, data: result, updateTime: previous.updateTime }, audit(staff, 'review-profile-correction', id)], guard);
  return json(result);
}
