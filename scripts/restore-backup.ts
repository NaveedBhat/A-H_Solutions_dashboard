// Loads a backup made with "System → Download full backup" back into a D1 database.
//   node --import tsx scripts/restore-backup.ts backup.json.gz (--remote|--local) [--db ah-dashboard] [--env local] [--persist-to dir]
// Existing records with the same id are replaced; nothing is deleted. Run it into a scratch database first to rehearse.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { indexed } from '../worker/database';
import { backupCollections } from '../shared/system';

const args = process.argv.slice(2);
const flag = (name: string) => { const at = args.indexOf('--' + name); return at >= 0 ? args[at + 1] : undefined; };
const valueFlags = new Set(['--db', '--env', '--persist-to']);
const file = args.find((arg, index) => !arg.startsWith('--') && !valueFlags.has(args[index - 1] ?? ''));
if (!file) { console.error('Usage: restore-backup.ts <backup.json[.gz]> (--remote|--local) [--db name] [--env local] [--persist-to dir]'); process.exit(1); }

const local = args.includes('--local');
if (local === args.includes('--remote')) throw new Error('Choose exactly one restore target: --local or --remote.');
const raw = readFileSync(file);
type Entry = { id: string; sortAt: string; data: Record<string, unknown> };
const backup = JSON.parse((file.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8')) as { app?: string; format?: number; collections?: Record<string, Entry[]> };
if (backup.app !== 'ah-dashboard' || !backup.collections || typeof backup.collections !== 'object'
  || (backup.format !== undefined && backup.format !== 1 && backup.format !== 2)) {
  throw new Error('This is not a supported A&H dashboard backup file.');
}
const knownCollections = new Set<string>(backupCollections);

const q = (value: unknown) => value === null || value === undefined ? 'NULL' : "'" + String(value).replaceAll("'", "''") + "'";
const statements: string[] = [];
const counts: Record<string, number> = {};
for (const [collection, items] of Object.entries(backup.collections)) {
  if (!knownCollections.has(collection) || !Array.isArray(items)) throw new Error('Unsupported backup collection: ' + collection);
  for (const entry of items) {
    if (!entry || typeof entry !== 'object' || (backup.format === 2 &&
      (typeof entry.id !== 'string' || !entry.id || typeof entry.sortAt !== 'string' || !entry.sortAt
        || !entry.data || typeof entry.data !== 'object'))) {
      throw new Error('Invalid backup entry in ' + collection + '.');
    }
    if (collection === 'portalAudit') {
      // Row numbers are local to each database. Deduplicate by the event fields and let SQLite assign the row number.
      const item = (backup.format === 2 ? entry.data : entry) as { at?: string; actor?: string; action?: string; recordId?: string; detail?: string };
      if (!item.at || !item.action) throw new Error('An Activity log entry is missing its time or action; the backup may be damaged.');
      const fields = [item.at, item.actor ?? '', item.action, item.recordId ?? '', item.detail ?? null].map(q);
      statements.push(`INSERT INTO audit_log (at, actor, action, record_id, detail) SELECT ${fields.join(', ')}
        WHERE NOT EXISTS (SELECT 1 FROM audit_log WHERE at = ${fields[0]} AND actor = ${fields[1]}
          AND action = ${fields[2]} AND record_id = ${fields[3]} AND detail IS ${fields[4]});`);
      counts[collection] = (counts[collection] ?? 0) + 1;
      continue;
    }
    // Format 2 carries the id and ordering time; older backups held bare records, so fall back to what the record itself says.
    const item = backup.format === 2 ? entry.data : (entry as unknown as Record<string, unknown>);
    const id = String(backup.format === 2 ? entry.id : ((item as { id?: string }).id ?? (item as { uid?: string }).uid ?? ''));
    if (!id) throw new Error(`A record in ${collection} has no id; the backup may be damaged.`);
    const c = indexed(collection, item);
    const sortAt = backup.format === 2 ? entry.sortAt : c.sortAt;
    statements.push(`INSERT OR REPLACE INTO records (collection, id, snapshot, rev, sort_at, workflow_state, project_scope, archive_owner, employee_owner, attendance_owner, period, previous_project, record_date)
      VALUES (${[collection, id, JSON.stringify(item), 1, sortAt, c.workflowState, c.projectScope, c.archiveOwner, c.employeeOwner, c.attendanceOwner, c.period, c.previousProject, c.recordDate].map(q).join(', ')});`);
    counts[collection] = (counts[collection] ?? 0) + 1;
  }
}
const dir = mkdtempSync(join(tmpdir(), 'ah-restore-'));
try {
  const db = flag('db') ?? (local ? 'ah-dashboard-local' : 'ah-dashboard');
  const target = local ? ['--local', '--env', flag('env') ?? 'local', ...(flag('persist-to') ? ['--persist-to', flag('persist-to')!] : [])] : ['--remote', ...(flag('env') ? ['--env', flag('env')!] : [])];
  for (let offset = 0, part = 1; offset < statements.length; offset += 500, part += 1) {
    const chunk = join(dir, `part-${part}.sql`);
    writeFileSync(chunk, statements.slice(offset, offset + 500).join('\n'));
    execFileSync('node_modules/.bin/wrangler', ['d1', 'execute', db, ...target, '--file', chunk], { stdio: ['ignore', 'ignore', 'inherit'] });
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(`Restored ${statements.length} records:`, JSON.stringify(counts));
