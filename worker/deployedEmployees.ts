import { z } from 'zod';
import type { Staff } from '../shared/domain';
import { deployedEmployeeInput, deployedEmployeesCollection, type DeployedEmployee } from '../shared/deployedEmployees';
import { database } from './database';
import type { Env } from './environment';
import { body, HttpError, json } from './http';
import { audit } from './offers';
import { employeeCollection } from './employees';
import { heldSections } from './features';

export async function deployedEmployeesApi(request: Request, env: Env, staff: Staff, url: URL) {
  if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can access deployed employee records.');
  const id = url.pathname.split('/')[4];
  const db = database(env);
  const collection = deployedEmployeesCollection;

  if (request.method === 'GET' && !id) {
    const query = z.string().trim().max(120).parse(url.searchParams.get('q') ?? '');
    const cursor = z.string().max(100).nullable().parse(url.searchParams.get('cursor'));
    return json(await db.list<DeployedEmployee>(collection, cursor, { search: query }));
  }

  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed.');

  async function linkGuard(employeeId: string | null | undefined) {
    if (!employeeId) return;
    if (heldSections(env).includes('employees')) throw new HttpError(403, 'The Employees directory is coming soon.');
    if (!await db.get(employeeCollection, employeeId)) throw new HttpError(404, 'The selected employee was not found.');
    return db.statement("SELECT CASE WHEN EXISTS (SELECT 1 FROM records WHERE collection = ? AND id = ?) THEN 1 ELSE json('write-conflict') END", employeeCollection, employeeId);
  }
  if (!id) {
    const { employeeId, ...fields } = deployedEmployeeInput.parse(await body(request));
    const data: DeployedEmployee = {
      ...fields, employeeId: employeeId ?? undefined,
      id: crypto.randomUUID(),
      revision: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    await db.commit([{ collection, id: data.id, data }, audit(staff, 'add-deployed-employee', data.id)], await linkGuard(employeeId));
    return json(data, 201);
  }

  const { revision, fields } = z.strictObject({
    revision: z.uuid(),
    fields: deployedEmployeeInput,
  }).parse(await body(request));
  const stored = await db.get<DeployedEmployee>(collection, id);
  if (!stored) throw new HttpError(404, 'Deployed employee record was not found.');
  if (stored.data.revision !== revision) throw new HttpError(409, 'This record changed. Refresh the register before editing it again.');
  const { employeeId, ...details } = fields;
  const data: DeployedEmployee = {
    ...stored.data, ...details, revision: crypto.randomUUID(),
    employeeId: employeeId === undefined ? stored.data.employeeId : employeeId ?? undefined,
  };
  const guard = data.employeeId === stored.data.employeeId ? undefined : await linkGuard(data.employeeId);
  await db.commit([{ collection, id, updateTime: stored.updateTime, data }, audit(staff, 'edit-deployed-employee', id)], guard);
  return json(data);
}
