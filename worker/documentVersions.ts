import { z } from 'zod';
import { documentRevisionSchema, type DocumentVersion, type Staff } from '../shared/domain';
import type { Env } from './environment';
import { database, WriteConflict, type Database, type Write } from './database';
import { body, HttpError, json } from './http';
import { audit } from './offers';

type Versioned = DocumentVersion & {
  id: string; state: string; createdBy: string; createdAt: string; updatedAt: string;
};
type DraftInput = Pick<Versioned, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'version' | 'replacesId' | 'revisionReason'> & { state: 'draft' };

export async function reviseDocument<T extends Versioned>(
  request: Request, env: Env, staff: Staff, collection: string, id: string,
  createDraft: (source: T, draft: DraftInput, editedFields: unknown) => Promise<T> | T,
  allowEditedReplacement = false,
) {
  if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can reissue or void documents.');
  const command = documentRevisionSchema.extend({
    edit: z.object({ updatedAt: z.iso.datetime(), fields: z.record(z.string(), z.unknown()) }).optional(),
  }).parse(await body(request));
  if (command.edit && (!allowEditedReplacement || command.action !== 'reissue')) {
    throw new HttpError(400, 'Edited fields are only supported for agreement replacements.');
  }
  const db = database(env);
  const stored = await db.get<T>(collection, id);
  if (!stored) throw new HttpError(404, 'Document was not found.');
  const source = stored.data;
  const now = new Date().toISOString();
  if (command.action === 'delete-voided') {
    if (!['portalOffers', 'portal_agreements'].includes(collection)) throw new HttpError(400, 'Deletion applies to offers and agreements.');
    if (source.state !== 'issued' || !source.voidedAt) throw new HttpError(409, 'Only voided documents can be deleted.');
    const writes: Write[] = [
      { collection, id, updateTime: stored.updateTime, remove: true, data: {} },
      audit(staff, 'delete-voided-document', id),
    ];
    if (source.replacesId) {
      const previous = await db.get<T>(collection, source.replacesId);
      if (previous?.data.replacementId === id) {
        const { replacementId: _removed, ...data } = previous.data;
        writes.push({ collection, id: source.replacesId, updateTime: previous.updateTime, data: { ...data, updatedAt: now } });
      }
    }
    if (source.replacementId) {
      const next = await db.get<T>(collection, source.replacementId);
      if (next?.data.replacesId === id) {
        const { replacesId: _removed, ...data } = next.data;
        writes.push({ collection, id: source.replacementId, updateTime: next.updateTime, data: { ...data, updatedAt: now } });
      }
    }
    try { await db.commit(writes); } catch (error) {
      if (error instanceof WriteConflict) throw new HttpError(409, 'This document changed a moment ago. Reopen it and try again.');
      throw error;
    }
    return json({ deleted: true, id });
  }
  if (command.action === 'discard') {
    // Only a document that was never issued can be discarded. The full record is kept in portalDiscarded (and so in every backup).
    if (!['draft', 'review'].includes(source.state)) throw new HttpError(409, 'Only drafts and documents in review can be discarded. Issued documents are voided instead.');
    const writes: Write[] = [
      { collection, id, updateTime: stored.updateTime, remove: true, data: {} },
      { collection: 'portalDiscarded', id: `${collection}:${id}`, data: { collection, id, record: source, reason: command.reason, discardedBy: staff.uid, discardedAt: now } },
      audit(staff, 'discard-document', id),
    ];
    // A discarded replacement draft frees the original document to be reissued again.
    if (source.replacesId) {
      const original = await db.get<T>(collection, source.replacesId);
      if (original && original.data.replacementId === id) {
        const { replacementId: _link, ...rest } = original.data;
        writes.push({ collection, id: original.data.id, updateTime: original.updateTime, data: { ...rest, updatedAt: now } });
      }
    }
    try { await db.commit(writes); } catch (error) {
      if (error instanceof WriteConflict) throw new HttpError(409, 'This document changed a moment ago. Reopen it and try again.');
      throw error;
    }
    return json({ discarded: true, id });
  }
  if (source.state !== 'issued') throw new HttpError(409, 'Issue the original document first.');
  if (command.action === 'void') {
    if (source.voidedAt) return json(source);
    const data = { ...source, voidedAt: now, voidedBy: staff.uid, voidReason: command.reason, updatedAt: now };
    await db.commit([{ collection, id, updateTime: stored.updateTime, data }, audit(staff, 'void-document', id)]);
    return json(data);
  }
  if (command.edit && (command.edit.updatedAt !== source.updatedAt || source.replacementId || source.supersededAt || source.voidedAt)) {
    throw new HttpError(409, 'This agreement changed. Reopen it to edit the current version.');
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
    ]);
  } catch (error) {
    if (error instanceof WriteConflict) throw new HttpError(409, 'This agreement changed. Reopen it to edit the current version.');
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
