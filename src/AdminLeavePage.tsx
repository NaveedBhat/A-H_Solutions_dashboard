import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { CalendarCheck, CalendarDays, CircleCheck, CircleX, ClipboardCheck, HeartPulse, SlidersHorizontal, Wallet } from 'lucide-react';
import { leaveStatus, type LeavePolicy, type LeaveRequest } from '../shared/employeeLeave';
import { api } from './client';
import { ReportButton } from './ReportButton';
import { shortDate } from './ui';

export function AdminLeavePage({ user, canManage }: { user: User; canManage: boolean }) {
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [today, setToday] = useState('');
  const [policy, setPolicy] = useState<LeavePolicy>();
  const [holidays, setHolidays] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [next, setNext] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all([
      api<{ items: LeaveRequest[]; today: string; next: string | null }>(user, '/leave-requests'),
      canManage ? api<LeavePolicy>(user, '/leave-policy') : undefined,
    ]).then(([records, settings]) => {
      if (!live) return;
      setRequests(records.items);
      setToday(records.today);
      setNext(records.next);
      setPolicy(settings);
      setHolidays(settings?.holidays.join('\n') ?? '');
    }, (failure: Error) => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [user, canManage]);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try { await task(); } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save leave changes.');
    } finally { setBusy(false); }
  }

  function savePolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!policy) return;
    void run(async () => {
      const saved = await api<LeavePolicy>(user, '/leave-policy', { ...policy, holidays: holidays.split(/\s+/).filter(Boolean) });
      setPolicy(saved);
      setHolidays(saved.holidays.join('\n'));
      setMessage('Leave policy saved.');
    });
  }

  return <div className="admin-review">
    <header className="admin-review-title">
      <span className="admin-review-icon" aria-hidden="true"><CalendarCheck size={21}/></span>
      <h1>Leave requests</h1>
      <div className="admin-review-export"><ReportButton user={user} report="leave-requests"/></div>
    </header>
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="module-notice" role="status">{message}</p>}
    <div className="admin-review-grid">
      <section className="panel admin-review-panel" aria-labelledby="leave-queue-title">
        <header className="admin-review-panel-head">
          <h2 id="leave-queue-title">Request queue</h2>
          <p>{canManage ? 'Approve or decline by the end of the leave date. Unanswered requests are approved the next day.' : 'View submitted leave requests and their status.'}</p>
        </header>
        {requests.length ? <ul className="admin-review-list">{requests.map(request => {
          const status = leaveStatus(request, today);
          const TypeIcon = request.type === 'Paid' ? Wallet : request.type === 'Sick' ? HeartPulse : CalendarDays;
          return <li key={request.id} className="admin-review-item">
            <div className="admin-review-item-head">
              <strong>{request.employeeName || request.employeeId}</strong>
              <span className="admin-review-status" data-status={status}>{status === 'pending' ? 'Pending' : status === 'approved' ? 'Approved' : status === 'rejected' ? 'Declined' : status}</span>
            </div>
            <div className="admin-review-item-meta">
              <span className="admin-review-leave-type" data-type={request.type}><TypeIcon size={14} aria-hidden="true"/> {request.type} leave</span>
              <time dateTime={request.date}>{shortDate(request.date)}</time>
            </div>
            {request.reason && <p className="admin-review-item-note">{request.reason}</p>}
            {canManage && status === 'pending' && <form className="admin-review-decision" onSubmit={event => {
              event.preventDefault();
              const form = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
              void run(async () => {
                const saved = await api<LeaveRequest>(user, '/leave-requests', { id: request.id, state: form.get('state'), decision: form.get('decision') });
                setRequests(items => items.map(item => item.id === saved.id ? saved : item));
                setMessage('Leave decision saved.');
              });
            }}>
              <label>Decision note<input name="decision" maxLength={500} placeholder="Required when declining"/></label>
              <div className="admin-review-actions"><button type="submit" className="button admin-review-approve" name="state" value="approved" disabled={busy}><CircleCheck size={15} aria-hidden="true"/> Approve</button>
                <button type="submit" className="button admin-review-decline" name="state" value="rejected" disabled={busy}><CircleX size={15} aria-hidden="true"/> Decline</button></div>
            </form>}
            {request.decision && <p className="admin-review-item-note"><strong>Decision note</strong><br/>{request.decision}</p>}
          </li>;
        })}</ul> : today ? <div className="admin-review-empty">
          <span className="admin-review-icon" aria-hidden="true"><ClipboardCheck size={21}/></span>
          <strong>No leave requests</strong><p>Requests from the Employee Portal will appear here.</p>
        </div> : !error && <p className="admin-review-loading" role="status">Loading leave requests…</p>}
        {next && <button className="button admin-review-more" disabled={busy} onClick={() => void run(async () => {
          const result = await api<{ items: LeaveRequest[]; next: string | null }>(user, '/leave-requests?cursor=' + encodeURIComponent(next));
          setRequests(items => [...items, ...result.items]); setNext(result.next);
        })}>Load more</button>}
      </section>
      {canManage && <section className="panel admin-review-panel admin-review-policy" aria-labelledby="leave-policy-title">
        <header className="admin-review-panel-head">
          <h2 id="leave-policy-title"><SlidersHorizontal size={17} aria-hidden="true"/> Leave policy</h2>
          <p>Set annual allowances and company holidays. Unpaid leave is available by approval.</p>
        </header>
        {policy ? <form onSubmit={savePolicy} className="admin-review-policy-form">
          <div className="admin-review-allowances">
            <label className="admin-review-allowance" data-type="Paid"><span><Wallet size={16} aria-hidden="true"/> Paid days per year</span>
              <input type="number" min="0" max="365" required value={policy.paid} onChange={event => setPolicy({ ...policy, paid: event.target.valueAsNumber })}/></label>
            <label className="admin-review-allowance" data-type="Sick"><span><HeartPulse size={16} aria-hidden="true"/> Sick days per year</span>
              <input type="number" min="0" max="365" required value={policy.sick} onChange={event => setPolicy({ ...policy, sick: event.target.valueAsNumber })}/></label>
          </div>
          <label>Company holidays<textarea rows={3} value={holidays} onChange={event => setHolidays(event.target.value)}
            placeholder="YYYY-MM-DD, one date per line"/></label>
          <button className="button primary" disabled={busy}>Save leave policy</button>
        </form> : !error && <p className="admin-review-loading" role="status">Loading leave policy…</p>}
      </section>}
    </div>
  </div>;
}
