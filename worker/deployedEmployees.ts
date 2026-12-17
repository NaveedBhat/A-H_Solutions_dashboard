import { z } from 'zod';
import type { Staff } from '../shared/domain';
import { deployedEmployeeFields, deployedEmployeesCollection, type DeployedEmployee } from '../shared/deployedEmployees';
import { database } from './database';
import type { Env } from './environment';
import { body, HttpError, json } from './http';
import { audit } from './offers';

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
  if (!id) {
    const data: DeployedEmployee = {
      ...deployedEmployeeFields.parse(await body(request)),
      id: crypto.randomUUID(),
      revision: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    await db.commit([{ collection, id: data.id, data }, audit(staff, 'add-deployed-employee', data.id)]);
    return json(data, 201);
  }

  const { revision, fields } = z.strictObject({
    revision: z.uuid(),
    fields: deployedEmployeeFields,
  }).parse(await body(request));
  const stored = await db.get<DeployedEmployee>(collection, id);
  if (!stored) throw new HttpError(404, 'Deployed employee record was not found.');
  if (stored.data.revision !== revision) throw new HttpError(409, 'This record changed. Refresh the register before editing it again.');
  const data = { ...stored.data, ...fields, revision: crypto.randomUUID() };
  await db.commit([{ collection, id, updateTime: stored.updateTime, data }, audit(staff, 'edit-deployed-employee', id)]);
  return json(data);
}
