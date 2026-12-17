import { Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { api, type PageResult } from './client';
import { SkeletonTable } from './ui';
import { ReportButton } from './ReportButton';

type Entry = { id: string; actor: string; action: string; recordId: string; at: string; detail?: string };
type Summary = { total: number; oldest: string | null; keepDays: number };
const sentence = (action: string) => {
  const text = action.replace(/[-:_]+/g, ' ').replace(/^portal /, '').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const when = (iso: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso));

/** A read-only record of who did what, newest first. Entries are written by the server and cannot be changed here. */
export function AuditLog({ user }: { user: User }) {
  const [items, setItems] = useState<Entry[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async (cursor?: string | null) => {
    setLoading(true); setError('');
    try {
      const page = await api<PageResult<Entry> & { summary?: Summary }>(user, '/system/audit' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
      setItems(previous => cursor ? [...previous, ...page.items] : page.items); setNext(page.next);
      if (page.summary) setSummary(page.summary);
    } catch (failure) { setError((failure as Error).message); } finally { setLoading(false); }
  }, [user]);
  useEffect(() => { void load(); }, [load]);
  const text = filter.trim().toLowerCase();
  const shown = text ? items.filter(item => `${item.actor} ${sentence(item.action)} ${item.recordId}`.toLowerCase().includes(text)) : items;
  return <section className="panel audit-log">
    <header className="panel-title"><div><h1>Activity log</h1><p>Every change made in the portal, newest first. Entries cannot be edited or removed.</p></div>
      <div className="audit-tools"><label className="search"><Search aria-hidden="true"/><input aria-label="Filter the loaded activity" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Filter by person or action"/></label><ReportButton user={user} report="activity-log"/></div>
    </header>
    {summary && <div className="audit-summary">
      <p><strong>{summary.total.toLocaleString('en-IN')}</strong> entries{summary.oldest ? <> · since {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(summary.oldest))}</> : null}.</p>
      <details className="audit-retention">
        <summary>Retention and backups</summary>
        <p>Entries older than {summary.keepDays} days are deleted automatically, from this list and from the database. Routine work (check-ins, field reports) is not logged because it is already on its own record. The full backup includes the log if you want to keep older history.</p>
      </details>
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="table-wrap stack"><table className="audit-table"><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Record</th></tr></thead>
      <tbody>{shown.map(item => <tr key={item.id}><td data-label="When"><time dateTime={item.at}>{when(item.at)}</time></td><td data-label="Who">{item.actor}</td><td data-label="Action"><span>{sentence(item.action)}</span>{item.detail && <small className="audit-detail">{item.detail}</small>}</td><td data-label="Record"><code title={item.recordId}>{item.recordId.slice(0, 18)}</code></td></tr>)}</tbody></table></div>
    {!shown.length && !loading && <p className="empty">{text ? 'No loaded entries match. Load more to look further back.' : 'Nothing has been recorded yet.'}</p>}
    {loading && !items.length && <SkeletonTable columns={4}/>}
    {next && !loading && <button className="button more" onClick={() => void load(next)}>Load older entries</button>}
  </section>;
}
