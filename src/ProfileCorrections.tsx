import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { ClipboardCheck, Copy, FilePenLine, Mail } from 'lucide-react';
import type { ProfileCorrection } from '../shared/employeePortal';
import { api } from './client';
import { ReportButton } from './ReportButton';
import { shortDate } from './ui';

export function WorkEmail({ email }: { email?: string }) {
  const [feedback, setFeedback] = useState('');
  async function copyEmail() {
    if (!email) return;
    try {
      await navigator.clipboard.writeText(email);
      setFeedback('Email copied.');
    } catch {
      setFeedback('Could not copy. You can select the address to copy it.');
    }
  }

  return <div className="employee-profile-email">
    <Mail size={17} aria-hidden="true"/>
    <dl><dt>Work email</dt><dd>{email || 'Unavailable'}</dd></dl>
    {email && <button type="button" className="button" aria-label="Copy work email" onClick={() => void copyEmail()}><Copy size={15} aria-hidden="true"/> Copy</button>}
    {feedback && <p role="status">{feedback}</p>}
  </div>;
}

export function ProfileCorrectionForm({ user }: { user: User }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const description = String(new FormData(form).get('description') ?? '').trim();
    if (!description) {
      setError('Describe what needs correcting.');
      return;
    }
    setBusy(true);
    setError('');
    setSubmitted(false);
    try {
      await api<ProfileCorrection>(user, '/employee-portal/profile-corrections', { description });
      form.reset();
      setSubmitted(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not submit your request.');
    } finally {
      setBusy(false);
    }
  }

  return <details className="employee-panel employee-profile-correction">
    <summary><FilePenLine size={17} aria-hidden="true"/> Request a correction</summary>
    <form onSubmit={submit}>
      <label>What needs correcting?
        <textarea name="description" rows={3} maxLength={500} required disabled={busy}
          placeholder="Tell us which detail is incorrect and what it should say."/>
      </label>
      <button className="button primary" disabled={busy}>{busy ? 'Sending…' : 'Send to admin'}</button>
    </form>
    {submitted && <p role="status">Request sent for admin review.</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}

type CorrectionPage = { items: ProfileCorrection[]; next: string | null };
const adminEndpoint = '/profile-corrections';

export function AdminProfileCorrections({ user }: { user: User }) {
  const [page, setPage] = useState<CorrectionPage>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    void api<CorrectionPage>(user, adminEndpoint).then(
      result => { if (live) setPage(result); },
      failure => { if (live) setError(failure.message); },
    );
    return () => { live = false; };
  }, [user, revision]);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update the review queue.');
    } finally {
      setBusy(false);
    }
  }

  const next = page?.next;
  return <div className="admin-review admin-review-corrections">
    <header className="admin-review-title">
      <span className="admin-review-icon" aria-hidden="true"><FilePenLine size={21}/></span>
      <h1>Profile corrections</h1>
      <div className="admin-review-export"><ReportButton user={user} report="profile-corrections"/></div>
    </header>
    {error && <p className="error" role="alert">{error} {!page && <button className="button" onClick={() => { setError(''); setRevision(value => value + 1); }}>Retry</button>}</p>}
    <section className="panel admin-review-panel" aria-labelledby="correction-queue-title">
      <header className="admin-review-panel-head">
        <h2 id="correction-queue-title">Review queue</h2>
        <p>Update the employee record if needed, then mark the request reviewed.</p>
      </header>
      {page?.items.length ? <ul className="admin-review-list">{page.items.map(item =>
        <li className="admin-review-item" key={item.id}>
          <div className="admin-review-item-head">
            <strong>{item.employeeName || item.employeeCode || 'Employee'}</strong>
            <span className="admin-review-status" data-status={item.state}>{item.state === 'pending' ? 'Pending review' : 'Reviewed'}</span>
          </div>
          <div className="admin-review-item-meta">
            {item.employeeCode && <span>{item.employeeCode}</span>}
            {Number.isFinite(Date.parse(item.createdAt)) && <time dateTime={item.createdAt}>{shortDate(item.createdAt)}</time>}
          </div>
          {item.description && <p className="admin-review-item-note">{item.description}</p>}
          {item.state === 'pending' && <div className="admin-review-actions"><button className="button admin-review-approve" disabled={busy} onClick={() => void run(async () => {
            const saved = await api<ProfileCorrection>(user, adminEndpoint, { id: item.id });
            setPage(current => current && { ...current, items: current.items.map(row => row.id === saved.id ? saved : row) });
          })}><ClipboardCheck size={16} aria-hidden="true"/> Mark reviewed</button></div>}
        </li>
      )}</ul> : page ? <div className="admin-review-empty">
        <span className="admin-review-icon" aria-hidden="true"><ClipboardCheck size={21}/></span>
        <strong>No profile correction requests</strong><p>Requests from the Employee Portal will appear here.</p>
      </div> : !error && <p className="admin-review-loading" role="status">Loading requests…</p>}
      {next && <button className="button admin-review-more" disabled={busy} onClick={() => void run(async () => {
        const result = await api<CorrectionPage>(user, adminEndpoint + '?cursor=' + encodeURIComponent(next));
        setPage(current => current && { items: [...current.items, ...result.items], next: result.next });
      })}>Load more</button>}
    </section>
  </div>;
}
