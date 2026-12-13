import { EmployeeDropdown } from './EmployeeDropdown';
import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { Clock3, Coffee, Laptop, MapPin, Utensils } from 'lucide-react';
import { defaultEmployeeBreakPolicy, employeePresenceDurations, type EmployeeBreakPolicy, type EmployeePresence, type EmployeePresenceDuration, type EmployeePresenceMode } from '../shared/employeePortal';
import { api } from './client';

const options = [
  { mode: 'available', icon: Laptop, label: 'Available', description: 'Available for collaboration' },
  { mode: 'meal', icon: Utensils, label: 'Meal break', description: 'Meal break' },
  { mode: 'break', icon: Coffee, label: 'Short break', description: 'Short break' },
] as const;
type PresenceResponse = EmployeePresence & { breakPolicy?: EmployeeBreakPolicy };
const endpoint = '/employee-portal/presence';

export function EmployeePresenceControls({ user, attendanceLabel, workLocation }: { user: User; attendanceLabel: string; workLocation?: string }) {
  const [presence, setPresence] = useState<EmployeePresence>();
  const [breakPolicy, setBreakPolicy] = useState(defaultEmployeeBreakPolicy);
  const [breakMinutes, setBreakMinutes] = useState<EmployeePresenceDuration>(defaultEmployeeBreakPolicy.shortMinutes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let live = true;
    void api<PresenceResponse>(user, endpoint).then(result => {
      if (live) {
        setPresence(result);
        if (result.breakPolicy) {
          setBreakPolicy(result.breakPolicy);
          setBreakMinutes(result.breakPolicy.shortMinutes);
        }
        setError('');
      }
    }, () => { if (live) setError('Could not load work status.'); });
    return () => { live = false; };
  }, [user, retry]);

  useEffect(() => {
    if (!presence?.endsAt) return;
    const timeout = window.setTimeout(() => {
      setPresence(current => current === presence ? { mode: 'available' } : current);
    }, Math.max(0, Date.parse(presence.endsAt) - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [presence]);

  async function choose(mode: EmployeePresenceMode, minutes?: EmployeePresenceDuration) {
    setBusy(true);
    setError('');
    try {
      const result = await api<PresenceResponse>(user, endpoint, { mode, ...(minutes ? { minutes } : {}) });
      setPresence(result);
      if (result.breakPolicy) setBreakPolicy(result.breakPolicy);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save work status.');
    } finally { setBusy(false); }
  }

  const active = options.find(option => option.mode === presence?.mode);
  const endsAt = presence?.endsAt && new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
  }).format(new Date(presence.endsAt)).toUpperCase();

  return <div className="employee-presence">
    <span className="employee-shift-label">Status</span>
    <div className="employee-presence-options" role="group" aria-label="Set work status">
      {options.map(({ mode, icon: Icon, label, description }) => {
        const minutes = mode === 'break' ? breakMinutes : undefined;
        return <div className={'employee-presence-item employee-presence-item--' + mode} key={mode}>
          <div className={'employee-presence-option presence-' + mode + (mode === 'available' && attendanceLabel === 'Checked out' ? ' is-checked-out' : '')} data-selected={mode === active?.mode}>
          <button type="button" title={mode === 'meal' ? description + ' for ' + breakPolicy.mealMinutes + ' minutes' : minutes ? description + ' for ' + minutes + ' minutes' : description}
            aria-label={mode === 'available' ? attendanceLabel + ', set work status to available' : undefined} aria-pressed={mode === active?.mode} disabled={busy || !presence} onClick={() => void choose(mode, minutes)}>
            <Icon size={17} aria-hidden="true"/><span>{mode === 'available' ? attendanceLabel : label}</span>{mode === 'meal' && <small>{breakPolicy.mealMinutes} min</small>}
          </button>
          {minutes && <div className="employee-presence-duration">
            <EmployeeDropdown compact label={label + ' duration'} value={minutes} disabled={busy || !presence}
              options={employeePresenceDurations.map(duration => ({ value: duration, label: duration + ' min' }))}
              onChange={setBreakMinutes}/>
          </div>}
          </div>
          <span className="employee-presence-end" role="status">{mode === active?.mode && endsAt &&
            <span><Clock3 size={12} aria-hidden="true"/> Ends {endsAt}</span>}</span>
        </div>;
      })}
      {workLocation && <span className="employee-shift-chip employee-presence-location"><MapPin size={16} aria-hidden="true"/> {workLocation}</span>}
    </div>
    {error && <span className="employee-presence-error" role="alert">{error} {!presence &&
      <button type="button" className="employee-text-action" onClick={() => setRetry(value => value + 1)}>Retry</button>}</span>}
  </div>;
}
