import { z } from 'zod';
import { backupCollections, issuedCollections, type BackupSnapshot } from '../shared/system';
import type { Offer, Staff } from '../shared/domain';
import type { ModuleRecord } from '../shared/modules';
import { checkArchivePdf, repairPdf } from './archive';
import { database } from './database';
import { heldSections } from './features';
import { audit } from './offers';
import type { Env } from './environment';
import { HttpError, json } from './http';
import { auditCutoff, keepDays } from './auditPolicy';
import { fullBackup } from './fullBackup';

function ensure(condition: boolean, status: number, message: string): asserts condition { if (!condition) throw new HttpError(status, message); }

/** Public, data-free check for uptime monitors: can the Worker reach its database and its file storage? */
export async function health(env: Env) {
  const check = async (task: () => Promise<unknown>) => { try { await task(); return true; } catch { return false; } };
  const [database_, storage] = await Promise.all([check(() => database(env).ping()), check(() => env.DOCUMENTS.head('health-check'))]);
  return json({ ok: database_ && storage, database: database_, storage, heldSections: heldSections(env), at: new Date().toISOString() }, database_ && storage ? 200 : 503);
}

/** Administrator tools: usage numbers, a paged backup, and a checker for the PDF archive. */
export async function system(request: Request, env: Env, staff: Staff, operation: string) {
  if (staff.role !== 'admin') throw new HttpError(403, 'Administrator access required.');
  const url = new URL(request.url);
  const db = database(env);
  if (operation === 'usage' && request.method === 'GET') {
    const counts = await db.counts();
    return json({ collections: counts, records: counts.reduce((sum, row) => sum + Number(row.total), 0), at: new Date().toISOString() });
  }
  if (operation === 'status' && request.method === 'GET') return json({ lastBackup: (await db.get<{ at: string; by: string }>('portalMeta', 'backup'))?.data ?? null });
  if (operation === 'backup-done' && request.method === 'POST') {
    // The browser calls this once a full backup file has been written, so the dashboard can remind you when one is overdue.
    const previous = await db.get('portalMeta', 'backup');
    const note = { at: new Date().toISOString(), by: staff.displayName };
    await db.commit([{ collection: 'portalMeta', id: 'backup', data: note, ...(previous ? { updateTime: previous.updateTime } : {}) }, audit(staff, 'backup-downloaded', 'backup')]);
    return json(note);
  }
  if (operation === 'audit' && request.method === 'GET') {
    const cursor = url.searchParams.get('cursor');
    const cutoff = auditCutoff();
    const [page, summary] = await Promise.all([
      db.auditPage(cursor, undefined, cutoff),
      cursor ? null : db.auditSummary(cutoff),
    ]);
    return json({ ...page, ...(summary ? { summary: { ...summary, keepDays } } : {}) });
  }
  if (operation === 'backup' && request.method === 'GET') {
    if (!url.searchParams.has('collection')) {
      const collections = await db.backupSnapshot(backupCollections);
      if (!collections) throw new HttpError(413, 'This database exceeds the dashboard backup limit. Use the D1 export procedure in the runbook.');
      const snapshot: BackupSnapshot = { app: 'ah-dashboard', format: 2, exportedAt: new Date().toISOString(), collections };
      return url.searchParams.get('format') === 'bundle' ? fullBackup(env, snapshot) : json(snapshot);
    }
    // Raw records, 200 at a time. The browser stitches the pages into one file, so the heavy work happens there.
    const collection = z.enum(backupCollections).parse(url.searchParams.get('collection'));
    const cursor = url.searchParams.get('cursor');
    const page = await db.dump(collection, cursor, 200);
    return json({ collection, items: page.items, next: page.next });
  }
  if (operation === 'verify' || operation === 'repair') {
    // Re-checks stored PDFs (both copies) against the checksum written when they were issued. Bound the number of PDF bodies per call.
    // "repair" is the same walk, but heals a missing or damaged copy from the good one. It changes files, so it must be a POST.
    ensure(request.method === (operation === 'repair' ? 'POST' : 'GET'), 405, 'Method is unavailable.');
    const collection = z.enum(issuedCollections as [string, ...string[]]).parse(url.searchParams.get('collection'));
    const page = await db.dump(collection, url.searchParams.get('cursor'), 5, 'issued');
    const problems: { id: string; title: string; issue: string }[] = [];
    let repaired = 0;
    for (const entry of page.items) {
      const record = entry.data as Offer | ModuleRecord;
      const title = 'employee' in record && record.employee ? `${record.employee.name} (${record.id.slice(0, 8)})` : record.id;
      if (!record.objectKey || !record.checksum) { problems.push({ id: record.id, title, issue: 'No stored file is recorded.' }); continue; }
      if (operation === 'repair') {
        const result = await repairPdf(env, record.objectKey, record.checksum);
        if (result === 'lost') problems.push({ id: record.id, title, issue: 'Both copies are missing or damaged. Restore the file from your own backup.' });
        else if (result !== 'ok') repaired += 1;
      } else {
        const main = await checkArchivePdf(env.DOCUMENTS, record.objectKey, record.checksum);
        const copy = env.BACKUPS && await checkArchivePdf(env.BACKUPS, record.objectKey, record.checksum);
        if (main.status === 'intact' && (!copy || copy.status === 'intact')) continue;
        const issue = main.status === 'missing' ? 'The stored file is missing.'
          : main.status === 'damaged' ? 'The stored file does not match its checksum.'
          : main.status === 'metadata' ? 'The stored file has incorrect checksum metadata.' : 'The backup copy is missing or damaged.';
        problems.push({ id: record.id, title, issue });
      }
    }
    return json({ collection, checked: page.items.length, problems, repaired, next: page.next });
  }
  throw new HttpError(404, 'API route was not found.');
}
