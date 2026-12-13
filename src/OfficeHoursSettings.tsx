import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import type { OfficeHours } from '../shared/employeePortal';
import { api } from './client';

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const endpoint = '/office-hours';

export function OfficeHoursSettings({ user }: { user: User }) {
  const [draft, setDraft] = useState<OfficeHours>({ start: '', end: '', weekdays: [1, 2, 3, 4, 5] });
  const [saved, setSaved] = useState<OfficeHours | null>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError('');
    void api<OfficeHours | null>(user, endpoint).then(value => {
      if (!active) return;
      setSaved(value);
      if (value) setDraft(value);
    }, () => { if (active) setError('Could not load office hours.'); });
    return () => { active = false; };
  }, [user, attempt]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    if (!draft.weekdays.length || draft.end <= draft.start) {
      setError('Choose at least one workday and an end time after the start time.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      setSaved(await api<OfficeHours>(user, endpoint, draft));
      setMessage('Office hours saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save office hours.');
    } finally { setBusy(false); }
  }

  return <section className="panel office-hours-settings" aria-labelledby="office-hours-heading">
    <header><h2 id="office-hours-heading">Office hours</h2><p>Check-in opens 30 minutes before the start time. Work time counts within these hours, and open employee shifts close at the end time. Changes apply from today. All times are in IST.</p></header>
    {saved !== undefined && <form onSubmit={save}>
      <div className="office-hours-times">
        <label>Starts<input type="time" required value={draft.start} onChange={event => setDraft({ ...draft, start: event.target.value })}/></label>
        <label>Ends<input type="time" required value={draft.end} onChange={event => setDraft({ ...draft, end: event.target.value })}/></label>
      </div>
      <fieldset><legend>Workdays</legend><div className="office-hours-days">
        {weekdays.map((label, index) => {
          const day = (index + 1) % 7;
          return <label key={day}><input type="checkbox" checked={draft.weekdays.includes(day)}
            onChange={event => setDraft({ ...draft, weekdays: event.target.checked
              ? [...draft.weekdays, day] : draft.weekdays.filter(value => value !== day) })}/>{label}</label>;
        })}
      </div></fieldset>
      <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save office hours'}</button>
    </form>}
    {message && <p role="status">{message}</p>}
    {error && <p className="error" role="alert">{error} {saved === undefined &&
      <button type="button" className="button" onClick={() => setAttempt(value => value + 1)}>Retry</button>}</p>}
  </section>;
}
