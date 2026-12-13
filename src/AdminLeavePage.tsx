import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { CalendarCheck, CircleCheck, CircleX } from 'lucide-react';
import { leaveStatus, type LeavePolicy, type LeaveRequest } from '../shared/employeeLeave';
import { api } from './client';

export function AdminLeavePage({ user }: { user: User }) {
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
      api<LeavePolicy>(user, '/leave-policy'),
    ]).then(([records, settings]) => {
      if (!live) return;
      setRequests(records.items);
      setToday(records.today);
      setNext(records.next);
      setPolicy(settings);
      setHolidays(settings.holidays.join('\n'));
    }, (failure: Error) => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [user]);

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

  return <div className="employee-settings-grid">
    <section className="panel office-hours-settings">
      <header><h2>Leave requests</h2><p>Approve or decline requests before the leave date ends. Unanswered requests are auto-approved the next day.</p></header>
      {requests.length ? <ul className="employee-leave-list">{requests.map(request => {
        const status = leaveStatus(request, today);
        return <li key={request.id}><strong><CalendarCheck size={15}/> {request.employeeName} · {request.type} · {request.date}</strong>
          <span>{status}</span><p>{request.reason}</p>
          {status === 'pending' && <form onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
            void run(async () => {
              const saved = await api<LeaveRequest>(user, '/leave-requests', { id: request.id, state: form.get('state'), decision: form.get('decision') });
              setRequests(items => items.map(item => item.id === saved.id ? saved : item));
              setMessage('Leave decision saved.');
            });
          }}>
            <label>Decision note<input name="decision" maxLength={500} placeholder="Required when declining"/></label>
            <div className="office-hours-days"><button className="button primary" name="state" value="approved" disabled={busy}><CircleCheck size={15}/> Approve</button>
              <button className="button" name="state" value="rejected" disabled={busy}><CircleX size={15}/> Decline</button></div>
          </form>}
          {request.decision && <p>{request.decision}</p>}
        </li>;
      })}</ul> : <p>{today ? 'No leave requests.' : 'Loading leave requests…'}</p>}
      {next && <button className="button" disabled={busy} onClick={() => void run(async () => {
        const result = await api<{ items: LeaveRequest[]; next: string | null }>(user, '/leave-requests?cursor=' + encodeURIComponent(next));
        setRequests(items => [...items, ...result.items]); setNext(result.next);
      })}>Load more</button>}
    </section>
    <section className="panel office-hours-settings">
      <header><h2>Leave policy</h2><p>Annual allowances apply to Paid and Sick leave. Unpaid leave is available by approval.</p></header>
      {policy && <form onSubmit={savePolicy}>
        <div className="office-hours-times">
          <label>Paid days per year<input type="number" min="0" max="365" required value={policy.paid} onChange={event => setPolicy({ ...policy, paid: event.target.valueAsNumber })}/></label>
          <label>Sick days per year<input type="number" min="0" max="365" required value={policy.sick} onChange={event => setPolicy({ ...policy, sick: event.target.valueAsNumber })}/></label>
        </div>
        <label>Company holidays<textarea value={holidays} onChange={event => setHolidays(event.target.value)} placeholder={'YYYY-MM-DD, one date per line'}/></label>
        <button className="button primary" disabled={busy}>Save leave policy</button>
      </form>}
    </section>
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </div>;
}
