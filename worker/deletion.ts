import { employeeAccessCollection, employeeUid } from './employeePortal';
import { deleteRequestSchema, type DeleteType, type Staff } from '../shared/domain';
import type { PayrollRun } from '../shared/modules';
import { database, WriteConflict, type Write } from './database';
import type { Env } from './environment';
import { heldSections } from './features';
import { body, HttpError, json } from './http';
import { audit } from './offers';
import { payrollWrite } from './payrollRuns';

/** The fields of any stored record that deleting it has to look at. */
type Stored = {
  id: string; state?: string; objectKey?: string; replacesId?: string; replacementId?: string; supersededAt?: string; voidedAt?: string;
  localReference?: boolean; revision?: string; accountUid?: string; attendanceClockOpen?: boolean; updatedAt?: string;
  input?: { period?: string; employeeId?: string };
  title?: string; name?: string; displayName?: string; employee?: { name?: string };
};

const collectionOf = (type: DeleteType) => type === 'offers' ? 'portalOffers' : type === 'employees' ? 'portalEmployees' : type === 'staff' ? 'portalStaff' : 'portal_' + type;
const documentTypes: readonly DeleteType[] = ['offers', 'agreements', 'payslips', 'experience', 'field-survey', 'political-survey-telecaller'];
const payrollRuns = 'portalPayrollRuns';

/** Removes stored PDFs (both copies). The records are already gone, so a failure here only leaves an unreferenced file behind. */
async function deleteFiles(env: Env, keys: string[]) {
  for (let offset = 0; offset < keys.length; offset += 500) {
    const batch = keys.slice(offset, offset + 500);
    try {
      await env.DOCUMENTS.delete(batch);
      await env.BACKUPS?.delete(batch);
    } catch (error) { console.error('Could not remove stored PDFs', error instanceof Error ? error.name : 'error'); }
  }
}

/**
 * Administrators can delete a record for good, whatever its state. The record leaves the database, any issued PDF leaves storage,
 * and the Activity log keeps only who did it and to which record id. Anything that would leave other records pointing at nothing
 * is either cleaned up here (an employee's own records, a replacement chain) or refused with an explanation (a project still in use).
 */
export async function deleteApi(request: Request, env: Env, staff: Staff) {
  if (request.method !== 'POST') throw new HttpError(405, 'Method is unavailable.');
  if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can delete records.');
  const { type, id, discardDraft, revision } = deleteRequestSchema.parse(await body(request));
  if (heldSections(env).includes(type)) throw new HttpError(403, 'This section is coming soon.');

  const db = database(env);
  const collection = collectionOf(type);
  const stored = await db.get<Stored>(collection, id);
  if (!stored) throw new HttpError(404, 'This record was not found. It may already have been deleted.');
  const record = stored.data;
  if (type === 'deployed-employees' && (!revision || record.revision !== revision)) {
    throw new HttpError(409, 'This record changed. Refresh the register before deleting it.');
  }
  const now = new Date().toISOString();
  const writes: Write[] = [{ collection, id, data: {}, remove: true, updateTime: stored.updateTime }];
  const files = record.objectKey ? [record.objectKey] : [];
  let guard: D1PreparedStatement | undefined;
  const after: D1PreparedStatement[] = [];
  const summary: { removedRecords?: number } = {};

  if (discardDraft) {
    if ((type !== 'offers' && type !== 'agreements') || record.state !== 'draft' || record.localReference) {
      throw new HttpError(409, 'Only offer letters and agreements that are still drafts can be permanently discarded.');
    }
  } else if ((type === 'offers' || type === 'agreements') && !record.voidedAt) {
    throw new HttpError(409, 'Void this document before permanently deleting it. Use Discard for a draft.');
  }

  if (documentTypes.includes(type)) {
    if (type === 'payslips' && record.input?.period) {
      // A payslip that counts in a locked payroll period is part of closed accounts.
      const counted = !record.voidedAt && !record.replacesId && !record.localReference;
      const run = await db.get<PayrollRun>(payrollRuns, record.input.period);
      if (counted && run?.data.state === 'locked') throw new HttpError(409, 'This payslip belongs to a locked payroll period, so it cannot be deleted.');
      writes.push(...await payrollWrite(db, record.input.period, !counted));
    }
    // Keep reissue chains tidy: the original can be reissued again, and a document that was replaced only by this one is current again.
    if (record.replacesId) {
      const previous = await db.get<Stored & Record<string, unknown>>(collection, record.replacesId);
      if (previous?.data.replacementId === id) {
        const { replacementId: _link, ...rest } = previous.data;
        const { supersededAt: _superseded, ...current } = rest;
        writes.push({ collection, id: record.replacesId, updateTime: previous.updateTime,
          data: { ...(previous.data.supersededAt && !record.voidedAt ? current : rest), updatedAt: now } });
      }
    }
    if (record.replacementId) {
      const next = await db.get<Stored & Record<string, unknown>>(collection, record.replacementId);
      if (next?.data.replacesId === id) {
        const { replacesId: _link, ...rest } = next.data;
        writes.push({ collection, id: record.replacementId, updateTime: next.updateTime, data: { ...rest, updatedAt: now } });
      }
    }
  } else if (type === 'employees') {
    after.push(db.statement(
      "UPDATE records SET snapshot = json_set(snapshot, '$.state', 'disabled'), rev = rev + 1 WHERE collection = ? AND id = ?",
      employeeAccessCollection, await employeeUid(id),
    ));
    const links = await db.employeeLinks(id);
    const periods = new Set(links.filter(link => link.collection === 'portal_payslips' && link.period && !link.voidedAt && !link.replacesId).map(link => link.period!));
    for (const period of periods) {
      if ((await db.get<PayrollRun>(payrollRuns, period))?.data.state === 'locked') {
        throw new HttpError(409, `This employee has a payslip in the locked payroll period ${period}, so the employee cannot be deleted.`);
      }
    }
    // Touch each open run in the delete transaction, so a competing lock and this delete cannot both commit.
    for (const period of periods) writes.push(...await payrollWrite(db, period, false));
    guard = db.guardEmployeeDeletion(id, [...periods]);
    files.push(...links.flatMap(link => link.objectKey ? [link.objectKey] : []));
    after.push(db.removeEmployeeLinks(id), db.statement("DELETE FROM records WHERE collection = 'portalAttendanceClocks' AND id = ?", id));
    summary.removedRecords = links.length;
  } else if (type === 'projects' || type === 'government') {
    const usage = await db.projectUsage(id);
    if (usage.employees || usage.accounts) {
      const parts = [usage.employees && `${usage.employees} employee${usage.employees === 1 ? '' : 's'}`, usage.accounts && `${usage.accounts} field account${usage.accounts === 1 ? '' : 's'}`].filter(Boolean);
      throw new HttpError(409, `This project is still used by ${parts.join(' and ')}. Reassign or remove them first.`);
    }
    if (usage.history) throw new HttpError(409, 'This project has linked records or assignment history. Keep the project to preserve those records.');
    guard = db.guardProjectDeletion(id);
  } else if (type === 'staff') {
    if (id === staff.uid) throw new HttpError(409, 'Another administrator must delete your own account.');
    guard = db.statement(`SELECT CASE WHEN EXISTS(
      SELECT 1 FROM records WHERE collection = 'portalStaff' AND id = ?
        AND json_extract(snapshot, '$.role') = 'admin' AND json_extract(snapshot, '$.active') = 1
      ) THEN 1 ELSE json('write-conflict') END`, staff.uid);
    after.push(db.statement(
      "DELETE FROM records WHERE collection = 'portal_credentials' AND json_extract(snapshot, '$.accountUid') = ?", id,
    ));
  } else if (type === 'credentials') {
    if (record.accountUid) {
      if (record.accountUid === staff.uid) throw new HttpError(409, 'You cannot delete your own account.');
      const account = await db.get('portalStaff', record.accountUid);
      if (account) writes.push({ collection: 'portalStaff', id: record.accountUid, updateTime: account.updateTime, data: {}, remove: true });
    }
  } else if (type === 'attendance' && record.attendanceClockOpen && record.input?.employeeId) {
    const shift = await db.get<{ recordId: string }>('portalAttendanceClocks', record.input.employeeId);
    if (shift?.data.recordId === id) writes.push({ collection: 'portalAttendanceClocks', id: record.input.employeeId, updateTime: shift.updateTime, data: {}, remove: true });
  }

  // The log keeps what was deleted by name, since the record itself is gone.
  const label = record.displayName ?? record.name ?? record.title ?? record.employee?.name;
  writes.push(audit(staff, 'delete-' + type, id, [label, summary.removedRecords ? `${summary.removedRecords} linked records removed` : ''].filter(Boolean).join(' · ')));
  try {
    await db.commit(writes, guard, after);
  } catch (error) {
    if (error instanceof WriteConflict) throw new HttpError(409, 'This record changed a moment ago. Reopen it and try again.');
    throw error;
  }
  await deleteFiles(env, files);
  return json({ deleted: true, id, type, ...summary });
}
