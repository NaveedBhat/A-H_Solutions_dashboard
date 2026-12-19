import { employeeAccessCollection, employeeUid } from './employeePortal';
import { deleteRequestSchema, type DeleteType, type Staff } from '../shared/domain';
import type { DocumentModule, PayrollRun } from '../shared/modules';
import { database, WriteConflict, type Database, type Write } from './database';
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
const documentTypes: readonly (DocumentModule | 'offers')[] = ['offers', 'agreements', 'payslips', 'experience', 'field-survey', 'political-survey-telecaller'];
const payrollRuns = 'portalPayrollRuns';
const pdfDeletionCollection = 'portalPendingPdfDeletions';
type PdfDeletion = { id: string; token: string; keys: string[]; createdAt: string };
const pendingPdfMessage = 'The record was removed. PDF cleanup is pending and will retry automatically. You can retry now.';

/** Deletes both copies independently and retries a failed bucket once. */
async function deleteFiles(env: Env, keys: string[]) {
  let complete = true;
  for (let offset = 0; offset < keys.length; offset += 500) {
    const batch = keys.slice(offset, offset + 500);
    const results = await Promise.all([env.DOCUMENTS, env.BACKUPS].map(async bucket => {
      if (!bucket) return true;
      try {
        await bucket.delete(batch);
        return true;
      } catch {
        try {
          await bucket.delete(batch);
          return true;
        } catch (error) {
          console.error('Could not remove stored PDFs', error instanceof Error ? error.name : 'error');
          return false;
        }
      }
    }));
    complete = results.every(Boolean) && complete;
  }
  return complete;
}

async function finishPdfDeletion(env: Env, db: Database, job: PdfDeletion) {
  if (!await deleteFiles(env, job.keys)) return false;
  // A concurrent retry may have finished this job and a later delete may be using the same record ID.
  await db.statement(
    "DELETE FROM records WHERE collection = ? AND id = ? AND json_extract(snapshot, '$.token') = ?",
    pdfDeletionCollection, job.id, job.token,
  ).run();
  return true;
}

export async function retryPendingPdfDeletions(env: Env) {
  const db = database(env);
  const { results } = await db.statement(
    'SELECT snapshot FROM records WHERE collection = ? ORDER BY sort_at ASC, id ASC LIMIT 10',
    pdfDeletionCollection,
  ).all<{ snapshot: string }>();
  for (const { snapshot } of results) await finishPdfDeletion(env, db, JSON.parse(snapshot) as PdfDeletion);
}

/**
 * Administrators can delete a record for good, whatever its state. The record leaves the database, any issued PDF leaves storage,
 * and the Activity log keeps only who did it and to which record id. Anything that would leave other records pointing at nothing
 * is either cleaned up here (an employee's own records, a replacement chain) or refused with an explanation (a project still in use).
 */
export async function deleteApi(request: Request, env: Env, staff: Staff) {
  if (request.method !== 'POST') throw new HttpError(405, 'Method is unavailable.');
  if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can delete records.');
  return deleteRecord(env, staff, deleteRequestSchema.parse(await body(request)));
}

export async function deleteRecord(
  env: Env, staff: Staff,
  { type, id, discardDraft, revision }: { type: DeleteType; id: string; discardDraft?: boolean; revision?: string },
  revisionAction?: { action: 'discard' | 'delete-voided'; reason?: string },
) {
  if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can delete records.');
  if (heldSections(env).includes(type)) throw new HttpError(403, 'This section is coming soon.');

  const db = database(env);
  const collection = collectionOf(type);
  const jobId = `${type}:${id}`;
  const stored = await db.get<Stored>(collection, id);
  const document = documentTypes.some(documentType => documentType === type);
  // An employee or a primary payslip can be recreated with the same ID during an outage.
  if (revisionAction?.action !== 'discard' && (type === 'employees' || type === 'payslips' || (!stored && document))) {
    const pending = await db.get<PdfDeletion>(pdfDeletionCollection, jobId);
    if (pending) {
      if (!await finishPdfDeletion(env, db, pending.data)) throw new HttpError(503, pendingPdfMessage);
      if (stored) throw new HttpError(409, 'PDF cleanup finished for the previous record. Refresh before deleting the current record.');
      return json(revisionAction?.action === 'delete-voided' ? { deleted: true, id } : { deleted: true, id, type });
    }
  }
  if (!stored) throw new HttpError(404, 'This record was not found. It may already have been deleted.');
  const record = stored.data;
  if (revisionAction?.action === 'delete-voided' && (record.state !== 'issued' || !record.voidedAt)) {
    throw new HttpError(409, 'Only voided documents can be deleted.');
  }
  if (type === 'deployed-employees' && (!revision || record.revision !== revision)) {
    throw new HttpError(409, 'This record changed. Refresh the register before deleting it.');
  }
  if (record.state === 'issuing' && document) {
    throw new HttpError(409, 'This document has an issuance in progress. Retry issuance before deleting it.');
  }
  const now = new Date().toISOString();
  const writes: Write[] = [{ collection, id, data: {}, remove: true, updateTime: stored.updateTime }];
  const files = record.objectKey ? [record.objectKey] : [];
  let guard: D1PreparedStatement | undefined;
  const after: D1PreparedStatement[] = [];
  const summary: { removedRecords?: number } = {};

  if (revisionAction?.action === 'discard') {
    if (!document || record.localReference || !['draft', 'review'].includes(record.state ?? '')) {
      throw new HttpError(409, 'Only drafts and documents in review can be discarded.');
    }
  } else if (discardDraft) {
    if ((type !== 'offers' && type !== 'agreements') || record.state !== 'draft' || record.localReference) {
      throw new HttpError(409, 'Only offer letters and agreements that are still drafts can be permanently discarded.');
    }
  } else if ((type === 'offers' || type === 'agreements') && !record.voidedAt) {
    throw new HttpError(409, 'Void this document before permanently deleting it. Use Discard for a draft.');
  }

  if (document) {
    if (type === 'payslips' && record.input?.period) {
      // A payslip that counts in a locked payroll period is part of closed accounts.
      const counted = !record.voidedAt && !record.replacesId && !record.localReference;
      const run = await db.get<PayrollRun>(payrollRuns, record.input.period);
      if (counted && run?.data.state === 'locked') throw new HttpError(409, 'This payslip belongs to a locked payroll period, so it cannot be deleted.');
      writes.push(...await payrollWrite(db, record.input.period, !counted));
    }
    const [previous, next] = await Promise.all([
      record.replacesId ? db.get<Stored & Record<string, unknown>>(collection, record.replacesId) : undefined,
      record.replacementId ? db.get<Stored & Record<string, unknown>>(collection, record.replacementId) : undefined,
    ]);
    const linkedPrevious = previous?.data.replacementId === id ? previous : undefined;
    const linkedNext = next?.data.replacesId === id ? next : undefined;
    if (linkedPrevious) {
      const { replacementId: _link, supersededAt, ...rest } = linkedPrevious.data;
      writes.push({
        collection, id: linkedPrevious.data.id, updateTime: linkedPrevious.updateTime,
        data: { ...rest, replacementId: linkedNext?.data.id,
          supersededAt: linkedNext || record.state === 'issued' || record.voidedAt ? supersededAt : undefined, updatedAt: now },
      });
    }
    if (linkedNext) {
      const { replacesId: _link, ...rest } = linkedNext.data;
      writes.push({
        collection, id: linkedNext.data.id, updateTime: linkedNext.updateTime,
        data: { ...rest, replacesId: linkedPrevious?.data.id, updatedAt: now },
      });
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
    files.push(...links.flatMap(link => link.objectKey ? [link.objectKey] : []));
    guard = db.guardEmployeeDeletion(id, [...periods], files);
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
  writes.push(revisionAction
    ? audit(staff, revisionAction.action === 'discard' ? 'discard-document' : 'delete-voided-document', id, revisionAction.action === 'discard' ? revisionAction.reason : undefined)
    : audit(staff, 'delete-' + type, id, [label, summary.removedRecords ? `${summary.removedRecords} linked records removed` : ''].filter(Boolean).join(' · ')));
  const job: PdfDeletion | undefined = files.length
    ? { id: jobId, token: crypto.randomUUID(), keys: [...new Set(files)], createdAt: now }
    : undefined;
  if (job) writes.push({ collection: pdfDeletionCollection, id: jobId, data: job });
  try {
    await db.commit(writes, guard, after);
  } catch (error) {
    if (error instanceof WriteConflict) throw new HttpError(409, 'This record changed a moment ago. Reopen it and try again.');
    throw error;
  }
  if (job && !await finishPdfDeletion(env, db, job)) throw new HttpError(503, pendingPdfMessage);
  if (revisionAction?.action === 'discard') return json({ discarded: true, id });
  return json(revisionAction?.action === 'delete-voided' ? { deleted: true, id } : { deleted: true, id, type, ...summary });
}
