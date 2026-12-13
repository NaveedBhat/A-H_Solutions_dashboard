import { z } from 'zod';
import { changedOnly, templateProblem, type TemplateDoc, type TemplateOverrides, type TemplateSet } from '../documents/templates';
import { database, WriteConflict, type Database } from './database';
import type { Env } from './environment';
import { HttpError, body, json } from './http';
import { audit } from './offers';
import type { Staff } from '../shared/domain';

/**
 * Document wording. One state record per document holds the published wording and any unpublished draft; every publish also
 * writes an immutable numbered copy, so any earlier wording can be brought back. Issued PDFs are never rebuilt from these.
 */
export const stateCollection = 'portalTemplates';
export const versionCollection = 'portalTemplateVersions';
const docs = ['offer', 'agreement', 'experience'] as const;
type State = {
  id: TemplateDoc; version: number; overrides: TemplateOverrides; publishedAt?: string; publishedBy?: string; note?: string;
  draft: TemplateOverrides | null; draftAt?: string; draftBy?: string;
  /** Short list of past publishes (newest first). The full wording of each lives in its own record. */
  history?: { version: number; publishedAt: string; publishedBy: string; note: string }[];
};
type Version = { id: string; doc: TemplateDoc; version: number; overrides: TemplateOverrides; publishedAt: string; publishedBy: string; note: string };

const empty = (doc: TemplateDoc): State => ({ id: doc, version: 0, overrides: {}, draft: null });
const overridesSchema = z.record(z.string().max(60), z.array(z.string().max(4000)).max(60));

/** What every PDF needs to know: the published wording of each document. Three small reads. */
export async function publishedTemplates(db: Database): Promise<TemplateSet> {
  const states = await Promise.all(docs.map(doc => db.get<State>(stateCollection, doc)));
  const set: TemplateSet = { versions: { offer: 0, agreement: 0, experience: 0 }, overrides: { offer: {}, agreement: {}, experience: {} } };
  docs.forEach((doc, index) => {
    const state = states[index]?.data;
    if (state) { set.versions[doc] = state.version; set.overrides[doc] = state.overrides; }
  });
  return set;
}

export async function templates(request: Request, env: Env, staff: Staff, path: string[]) {
  const db = database(env);
  if (path[0] === 'published' && request.method === 'GET') {
    if (staff.role === 'field') throw new HttpError(403, 'This role cannot build documents.');
    return json(await publishedTemplates(db));
  }
  if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can manage document wording.');

  if (!path.length && request.method === 'GET') {
    const states = await Promise.all(docs.map(doc => db.get<State>(stateCollection, doc)));
    return json({
      states: Object.fromEntries(docs.map((doc, index) => [doc, states[index]?.data ?? empty(doc)])),
      history: docs.flatMap((doc, index) => (states[index]?.data.history ?? []).map(item => ({ ...item, id: `${doc}-${item.version}`, doc }))),
    });
  }

  const doc = z.enum(docs).safeParse(path[0]);
  if (!doc.success || request.method !== 'POST') throw new HttpError(404, 'Not found.');
  const action = path[1];
  const stored = await db.get<State>(stateCollection, doc.data);
  const state = stored?.data ?? empty(doc.data);
  const save = async (next: State, extra: { collection: string; id: string; data: object }[], event: string) => {
    try {
      await db.commit([{ collection: stateCollection, id: doc.data, data: next, ...(stored ? { updateTime: stored.updateTime } : {}) }, ...extra, audit(staff, event, doc.data)]);
    } catch (error) {
      if (error instanceof WriteConflict) throw new HttpError(409, 'Someone else changed this wording a moment ago. Reload and try again.');
      throw error;
    }
    return next;
  };
  const now = new Date().toISOString();

  if (action === 'draft') {
    // A draft carries every changed section in full, and the agreement wording alone is about 24,000 characters, so it needs more room than other forms.
    const overrides = changedOnly(overridesSchema.parse((await body(request, 131_072) as { overrides: unknown }).overrides));
    const problem = templateProblem(doc.data, overrides);
    if (problem) throw new HttpError(400, problem);
    return json(await save({ ...state, draft: overrides, draftAt: now, draftBy: staff.displayName }, [], 'template-draft'));
  }
  if (action === 'discard') return json(await save({ ...state, draft: null, draftAt: undefined, draftBy: undefined }, [], 'template-discard'));
  if (action === 'restore') {
    const { version } = z.object({ version: z.number().int().min(0) }).parse(await body(request));
    const old = version === 0 ? { overrides: {} } : (await db.get<Version>(versionCollection, `${doc.data}-${version}`))?.data;
    if (!old) throw new HttpError(404, 'That version was not found.');
    return json(await save({ ...state, draft: old.overrides, draftAt: now, draftBy: staff.displayName }, [], 'template-restore-draft'));
  }
  if (action === 'publish') {
    const { note } = z.object({ note: z.string().trim().max(300).default('') }).parse(await body(request));
    if (!state.draft) throw new HttpError(409, 'There is no draft to publish.');
    const problem = templateProblem(doc.data, state.draft);
    if (problem) throw new HttpError(400, problem);
    const version = state.version + 1;
    const record: Version = { id: `${doc.data}-${version}`, doc: doc.data, version, overrides: state.draft, publishedAt: now, publishedBy: staff.displayName, note };
    const history = [{ version, publishedAt: now, publishedBy: staff.displayName, note }, ...(state.history ?? [])].slice(0, 100);
    return json(await save({ id: doc.data, version, overrides: state.draft, publishedAt: now, publishedBy: staff.displayName, note, draft: null, history },
      [{ collection: versionCollection, id: record.id, data: record }], 'template-publish'));
  }
  throw new HttpError(404, 'Not found.');
}
