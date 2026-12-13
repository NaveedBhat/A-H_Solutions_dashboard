import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { Copy, FilePenLine, Mail } from 'lucide-react';
import type { ProfileCorrection } from '../shared/employeePortal';
import { api } from './client';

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
  return <section className="panel office-hours-settings">
    <header><h2>Profile corrections</h2><p>Check the requested details, update the employee record if needed, then mark the request reviewed.</p></header>
    {error && <p role="alert">{error} {!page && <button className="button" onClick={() => { setError(''); setRevision(value => value + 1); }}>Retry</button>}</p>}
    {page?.items.length ? <ul className="employee-leave-list profile-correction-list">{page.items.map(item =>
      <li key={item.id}>
        <strong>{item.employeeName} · {item.employeeCode}</strong>
        <p><time dateTime={item.createdAt}>{item.createdAt.slice(0, 10)}</time> · {item.state === 'pending' ? 'Pending review' : 'Reviewed'}</p>
        <p>{item.description}</p>
        {item.state === 'pending' && <button className="button primary" disabled={busy} onClick={() => void run(async () => {
          const saved = await api<ProfileCorrection>(user, adminEndpoint, { id: item.id });
          setPage(current => current && { ...current, items: current.items.map(row => row.id === saved.id ? saved : row) });
        })}>Mark reviewed</button>}
      </li>
    )}</ul> : !error && <p>{page ? 'No profile correction requests yet.' : 'Loading requests…'}</p>}
    {next && <button className="button" disabled={busy} onClick={() => void run(async () => {
      const result = await api<CorrectionPage>(user, adminEndpoint + '?cursor=' + encodeURIComponent(next));
      setPage(current => current && { items: [...current.items, ...result.items], next: result.next });
    })}>Load more</button>}
  </section>;
}
