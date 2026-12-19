import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { issuedCollections } from '../shared/system';
import { api, request } from './client';
import { buildBackupZip } from './backupDownload';
import { fileDate, saveFile } from './csv';
import { shortDate } from './ui';

type Usage = { collections: { collection: string; total: number }[]; records: number; at: string };
type Problem = { id: string; title: string; issue: string };

/** Administrator tools: how much is stored, a full backup you can keep, and a check that every issued PDF is still intact. */
export function SystemPanel({ user }: { user: User }) {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [status, setStatus] = useState('');
  const [problems, setProblems] = useState<Problem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ at: string; by: string } | null | undefined>(undefined);
  useEffect(() => { void api<{ lastBackup: { at: string; by: string } | null }>(user, '/system/status').then(result => setLast(result.lastBackup)).catch(() => setLast(undefined)); }, [user]);
  const age = last ? Math.floor((Date.now() - new Date(last.at).getTime()) / 86_400_000) : null;

  async function run(task: () => Promise<void>) {
    setBusy(true); setStatus('');
    try { await task(); } catch (failure) { setStatus((failure as Error).message); }
    finally { setBusy(false); }
  }
  const refresh = () => run(async () => setUsage(await api<Usage>(user, '/system/usage')));

  const checkArchive = () => run(async () => {
    let checked = 0; const found: Problem[] = [];
    for (const collection of issuedCollections) {
      let cursor: string | null = null;
      do {
        setStatus(`Checking issued documents… ${checked} checked`);
        const page: { checked: number; problems: Problem[]; next: string | null } = await api(user, `/system/verify?collection=${collection}${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
        checked += page.checked; found.push(...page.problems); cursor = page.next;
      } while (cursor);
    }
    setProblems(found);
    setStatus(found.length ? `${checked} documents checked. ${found.length} need attention.` : `All ${checked} issued documents are intact.`);
  });

  const repair = () => run(async () => {
    let checked = 0, repaired = 0; const found: Problem[] = [];
    for (const collection of issuedCollections) {
      let cursor: string | null = null;
      do {
        setStatus(`Repairing from the backup copies… ${checked} checked`);
        const page: { checked: number; problems: Problem[]; repaired: number; next: string | null } = await api(user, `/system/repair?collection=${collection}${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`, {});
        checked += page.checked; repaired += page.repaired; found.push(...page.problems); cursor = page.next;
      } while (cursor);
    }
    setProblems(found);
    setStatus(found.length ? `${repaired} repaired. ${found.length} could not be repaired: restore those files from your own backup.` : `${repaired} repaired. All ${checked} issued documents are intact in both places.`);
  });

  const backup = () => run(async () => {
    setStatus('Preparing the backup ZIP. This can take a moment while the archived PDFs are checked…');
    const response = await request(user, '/system/backup?format=bundle');
    if (!response.body) throw new Error('The backup download did not start. Try again.');
    const { archive, summary } = await buildBackupZip(response.body);
    saveFile(`ah-dashboard-backup-${fileDate()}.zip`, archive);
    const saved = `Backup downloaded with ${summary.records} records and ${summary.pdfsIncluded} PDFs.`;
    if (summary.issues) {
      setStatus(`${saved} ${summary.issues} PDF ${summary.issues === 1 ? 'issue needs' : 'issues need'} attention. See manifest.json.`);
      return;
    }
    try {
      setLast(await api<{ at: string; by: string }>(user, '/system/backup-done', {}));
      setStatus(`${saved} It contains personal and payroll data, so store it securely.`);
    } catch {
      setStatus(`${saved} The backup reminder could not be updated.`);
    }
  });

  return <section className="panel">
    <header className="panel-title"><div><h2>System</h2><p>Storage, backups and the PDF archive. Administrators only.</p></div></header>
    <div className="record-actions">
      <button type="button" className="button" disabled={busy} onClick={() => void refresh()}>Show storage use</button>
      <button type="button" className="button" disabled={busy} onClick={() => void checkArchive()}>Check issued PDFs</button>
      {problems && problems.length > 0 && <button type="button" className="button" disabled={busy} onClick={() => void repair()}>Repair from backup copies</button>}
      <button type="button" className="button" disabled={busy} onClick={() => void backup()}>Download full backup</button>
    </div>
    {last !== undefined && <p className={last === null || (age ?? 0) > 30 ? 'backup-note due' : 'backup-note'} role={last === null || (age ?? 0) > 30 ? 'alert' : undefined}>
      {last === null ? 'No full backup has been downloaded yet. Download one now and keep it somewhere safe.'
        : (age ?? 0) > 30 ? `The last full backup was ${age} days ago (${shortDate(last.at)}). Download a new one.`
          : `Last full backup: ${shortDate(last.at)}, ${age === 0 ? 'today' : `${age} day${age === 1 ? '' : 's'} ago`}, by ${last.by}.`}</p>}
    {status && <p role="status">{status}</p>}
    {usage && <dl className="details">{usage.collections.map(row => <div key={row.collection}><dt>{row.collection.replace(/^portal_?/, '') || 'staff'}</dt><dd>{row.total}</dd></div>)}
      <div><dt>Total records</dt><dd>{usage.records}</dd></div></dl>}
    {problems && problems.length > 0 && <ul className="queue">{problems.map(problem => <li key={problem.id}><div><strong>{problem.title}</strong><span>{problem.issue}</span></div></li>)}</ul>}
  </section>;
}
