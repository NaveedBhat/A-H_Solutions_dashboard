import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { ArrowUpRight } from 'lucide-react';
import { employeeMealDurations, employeePresenceDurations, type EmployeeBreakPolicy } from '../shared/employeePortal';
import { api } from './client';
import { OfficeHoursSettings } from './OfficeHoursSettings';

const endpoint = '/break-policy';

export function EmployeePortalSettings({ user }: { user: User }) {
  const [policy, setPolicy] = useState<EmployeeBreakPolicy>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError('');
    void api<EmployeeBreakPolicy>(user, endpoint)
      .then(value => { if (live) setPolicy(value); })
      .catch((failure: Error) => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [user, attempt]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!policy || busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      setPolicy(await api<EmployeeBreakPolicy>(user, endpoint, policy));
      setMessage('Break defaults saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save break defaults.');
    } finally { setBusy(false); }
  }

  return <div className="employee-settings-grid">
    <OfficeHoursSettings user={user}/>
    <section className="panel office-hours-settings" aria-labelledby="break-defaults-heading">
      <header><h2 id="break-defaults-heading">Break defaults</h2><p>Set the meal timer and the initial short-break duration. These timers update employee work status.</p></header>
      {policy && <form onSubmit={save}>
        <div className="office-hours-times">
          <label>Meal break<select value={policy.mealMinutes} disabled={busy}
            onChange={event => setPolicy({ ...policy, mealMinutes: Number(event.target.value) as EmployeeBreakPolicy['mealMinutes'] })}>
            {employeeMealDurations.map(minutes => <option value={minutes} key={minutes}>{minutes} min</option>)}
          </select></label>
          <label>Default short break<select value={policy.shortMinutes} disabled={busy}
            onChange={event => setPolicy({ ...policy, shortMinutes: Number(event.target.value) as EmployeeBreakPolicy['shortMinutes'] })}>
            {employeePresenceDurations.map(minutes => <option value={minutes} key={minutes}>{minutes} min</option>)}
          </select></label>
        </div>
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save break defaults'}</button>
      </form>}
      {message && <p role="status">{message}</p>}
      {error && <p className="error" role="alert">{error} {!policy &&
        <button type="button" className="button" onClick={() => setAttempt(value => value + 1)}>Retry</button>}</p>}
    </section>
    <section className="panel office-hours-settings" aria-labelledby="employee-access-heading">
      <header><h2 id="employee-access-heading">Employee access</h2><p>Create invitations and manage portal access from each employee’s profile.</p></header>
      <a className="button" href="#employees">Open employee directory <ArrowUpRight size={15}/></a>
    </section>
  </div>;
}
