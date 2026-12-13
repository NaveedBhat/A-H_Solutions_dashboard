import { z } from 'zod';
import { identifier, label, roleSchema, type Staff } from '../shared/domain';
import type { ModuleRecord } from '../shared/modules';
import type { StaffAccount, StaffProject } from '../shared/staffAccess';
import { findOrCreateStaffIdentity, staffIdentityEmails } from './credentials';
import { database, type Database, type Write } from './database';
import type { Env } from './environment';
import { heldSections } from './features';
import { body, HttpError, json } from './http';
import { audit } from './offers';

const collection = 'portalStaff';
const projectModules = ['projects', 'government'] as const;
const projectChoice = z.object({ id: identifier, module: z.enum(projectModules) });
const addAccount = z.object({
  displayName: label, email: z.string().trim().toLowerCase().pipe(z.email().max(250)),
  role: roleSchema, project: projectChoice.optional(),
});
const editAccess = z.object({
  previous: z.object({ role: roleSchema, active: z.boolean() }),
  role: roleSchema, active: z.boolean(), project: projectChoice.optional(),
});

async function initialProject(db: Database, env: Env, project: z.infer<typeof projectChoice>) {
  if (heldSections(env).includes(project.module)) throw new HttpError(403, 'This project register is coming soon.');
  const record = await db.get<ModuleRecord<'projects' | 'government'>>('portal_' + project.module, project.id);
  if (!record || record.data.state !== 'active' || record.data.input.stage !== 'Active') {
    throw new HttpError(404, 'The selected active project was not found.');
  }
  return { projectIds: [project.id], territories: [record.data.input.territory] };
}

export async function staffAccess(request: Request, env: Env, actor: Staff, id?: string) {
  if (actor.role !== 'admin') throw new HttpError(403, 'Only administrators can manage staff access.');
  const db = database(env);
  if (!id && request.method === 'GET') {
    const cursor = new URL(request.url).searchParams.get('cursor');
    const page = await db.list<StaffAccount>(collection, cursor);
    const missing = page.items.filter(account => !account.email).map(account => account.uid);
    if (!missing.length) return json(page);
    // Older staff records may only have an identity ID. Keep the register usable if lookup is temporarily unavailable.
    const emails = await staffIdentityEmails(env, missing).catch(() => new Map<string, string | undefined>());
    return json({ ...page, items: page.items.map(account => ({ ...account, email: account.email ?? emails.get(account.uid) })) });
  }
  if (id === 'projects' && request.method === 'GET') {
    const held = heldSections(env);
    const records = await Promise.all(projectModules.filter(key => !held.includes(key)).map(
      key => db.find<ModuleRecord<'projects' | 'government'>>('portal_' + key, { states: ['active'] }),
    ));
    return json(records.flat().filter(record => record.input.stage === 'Active')
      .map(({ id, title, module }): StaffProject => ({ id, title, module })));
  }
  if (request.method !== 'POST') throw new HttpError(405, 'This staff access action is unavailable.');

  // Check the acting administrator again inside the write transaction, so two administrators
  // cannot revoke one another's access at the same time or save after losing their own access.
  const activeAdmin = env.DB.prepare(`SELECT CASE WHEN EXISTS(
    SELECT 1 FROM records WHERE collection = ? AND id = ?
      AND json_extract(snapshot, '$.role') = 'admin' AND json_extract(snapshot, '$.active') = 1
    ) THEN 1 ELSE json('write-conflict') END`).bind(collection, actor.uid);

  if (!id) {
    const { email, displayName, role, project } = addAccount.parse(await body(request));
    if (role === 'payroll') throw new HttpError(400, 'Payroll is no longer available for new staff assignments.');
    if (project && role !== 'field') throw new HttpError(400, 'Only field staff use project assignments here.');
    const scope = project ? await initialProject(db, env, project) : { projectIds: [] };
    const uid = await findOrCreateStaffIdentity(env, email, displayName);
    if (await db.get(collection, uid)) throw new HttpError(409, 'This person already has a staff record. Edit their access in the list.');
    const account = { uid, email, displayName, role, active: true, ...scope };
    await db.commit([{ collection, id: uid, data: account }, audit(actor, 'grant-staff-access', uid)], activeAdmin);
    return json(account, 201);
  }

  identifier.parse(id);
  if (id === actor.uid) throw new HttpError(409, 'Another administrator must change your own access.');
  const { previous, role, active, project } = editAccess.parse(await body(request));
  const stored = await db.get<StaffAccount>(collection, id);
  if (!stored) throw new HttpError(404, 'This staff account was not found.');
  const account = stored.data;
  if (previous.role !== account.role || previous.active !== account.active) {
    throw new HttpError(409, 'This account changed. Refresh the list and try again.');
  }
  if (role === 'payroll' && account.role !== 'payroll') throw new HttpError(400, 'Payroll is no longer available for new staff assignments.');
  if (project && (role !== 'field' || account.projectIds.length)) {
    throw new HttpError(400, 'Only unassigned field staff can receive an initial project here.');
  }
  if (role === account.role && active === account.active && !project) return json(account);
  const scope = project ? await initialProject(db, env, project) : {};
  const next = { ...account, role, active, ...scope };
  const entries = [
    ...(role !== account.role ? [audit(actor, `change-staff-role-${account.role}-to-${role}`, id)] : []),
    ...(active !== account.active ? [audit(actor, active ? 'restore-staff-access' : 'revoke-staff-access', id)] : []),
    ...(project ? [audit(actor, 'assign-initial-staff-project', id)] : []),
  ];
  const changes: Write[] = [{ collection, id, data: next, updateTime: stored.updateTime }, ...entries];
  if (active !== account.active && id.startsWith('field-')) {
    const credentials = await db.get<ModuleRecord<'credentials'>>('portal_credentials', id);
    if (credentials?.data.accountUid === id) changes.push({
      collection: 'portal_credentials', id, updateTime: credentials.updateTime,
      data: { ...credentials.data, updatedAt: new Date().toISOString(), state: active ? 'active' : 'inactive' },
    });
  }
  await db.commit(changes, activeAdmin);
  return json(next);
}
