import { z } from 'zod';
import { deleteTypes, documentRevisionSchema, type DocumentVersion, type Staff } from '../shared/domain';
import type { Env } from './environment';
import { database, WriteConflict, type Database } from './database';
import { body, HttpError, json } from './http';
import { deleteRecord } from './deletion';
import { audit } from './offers';

type Versioned = DocumentVersion & {
  id: string; state: string; createdBy: string; createdAt: string; updatedAt: string;
};
type DraftInput = Pick<Versioned, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'version' | 'replacesId' | 'revisionReason'> & { state: 'draft' };

export async function reviseDocument<T extends Versioned>(
  request: Request, env: Env, staff: Staff, collection: string, id: string,
  createDraft: (source: T, draft: DraftInput, editedFields: unknown) => Promise<T> | T,
  allowEditedReplacement = false,
  draftGuard?: () => D1PreparedStatement | undefined,
) {
  if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can reissue or void documents.');
  const command = documentRevisionSchema.extend({
    reason: documentRevisionSchema.shape.reason.optional(),
    edit: z.object({ updatedAt: z.iso.datetime(), fields: z.record(z.string(), z.unknown()) }).optional(),
  }).parse(await body(request));
  if (command.edit && (!allowEditedReplacement || command.action !== 'reissue')) {
    throw new HttpError(400, 'Edited fields are unavailable for this revision.');
  }
  if (!command.edit) documentRevisionSchema.shape.reason.parse(command.reason);
  if (command.action === 'discard' || command.action === 'delete-voided') {
    if (command.action === 'delete-voided' && !['portalOffers', 'portal_agreements'].includes(collection)) {
      throw new HttpError(400, 'Deletion applies to offers and agreements.');
    }
    const type = collection === 'portalOffers' ? 'offers' : deleteTypes.find(key => collection === 'portal_' + key);
    if (!type) throw new HttpError(400, 'Deletion is unavailable for this document.');
    return deleteRecord(env, staff, { type, id }, { action: command.action, reason: command.reason });
  }
  const db = database(env);
  const stored = await db.get<T>(collection, id);
  if (!stored) throw new HttpError(404, 'Document was not found.');
  const source = stored.data;
  const now = new Date().toISOString();
  if (source.state !== 'issued') throw new HttpError(409, 'Issue the original document first.');
  if (command.action === 'void') {
    if (source.voidedAt) return json(source);
    const data = { ...source, voidedAt: now, voidedBy: staff.uid, voidReason: command.reason, updatedAt: now };
    await db.commit([{ collection, id, updateTime: stored.updateTime, data }, audit(staff, 'void-document', id)]);
    return json(data);
  }
  if (command.edit && (command.edit.updatedAt !== source.updatedAt || source.replacementId || source.supersededAt || source.voidedAt)) {
    throw new HttpError(409, 'This document changed. Reopen it to edit the current version.');
  }
  if (source.replacementId) {
    const existing = await db.get<T>(collection, source.replacementId);
    if (existing) return json(existing.data);
    throw new HttpError(409, 'The linked replacement could not be found.');
  }
  const draft = await createDraft(source, {
    id: crypto.randomUUID(), state: 'draft', createdBy: staff.uid, createdAt: now, updatedAt: now,
    version: (source.version ?? 1) + 1, replacesId: source.id, revisionReason: command.reason,
  }, command.edit?.fields);
  try {
    await db.commit([
      { collection, id, updateTime: stored.updateTime, data: { ...source, replacementId: draft.id, updatedAt: now } },
      { collection, id: draft.id, data: draft }, audit(staff, 'draft-replacement', draft.id),
    ], draftGuard?.());
  } catch (error) {
    if (error instanceof WriteConflict) throw new HttpError(409, 'This document changed. Reopen it to edit the current version.');
    throw error;
  }
  return json(draft, 201);
}

export async function supersedePrevious(db: Database, collection: string, record: Versioned) {
  if (!record.replacesId) return [];
  const previous = await db.get<Versioned>(collection, record.replacesId);
  if (!previous || previous.data.replacementId !== record.id) throw new HttpError(409, 'The original document link could not be verified.');
  return [{
    collection, id: previous.data.id, updateTime: previous.updateTime,
    data: { ...previous.data, supersededAt: record.updatedAt, updatedAt: record.updatedAt },
  }];
}
