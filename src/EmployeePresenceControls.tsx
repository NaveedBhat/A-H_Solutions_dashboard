import { EmployeeDropdown } from './EmployeeDropdown';
import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { Clock3, Coffee, Laptop, MapPin, Timer, Utensils } from 'lucide-react';
import { defaultEmployeeBreakPolicy, employeePresenceDurations, employeeUnpaidBreakDurations, type EmployeeBreakPolicy, type EmployeePresence, type EmployeePresenceDuration, type EmployeePresenceMode, type EmployeeUnpaidBreakDuration } from '../shared/employeePortal';
import { api } from './client';

const breakOptions = [
  { mode: 'meal', icon: Utensils, label: 'Meal break' },
  { mode: 'break', icon: Coffee, label: 'Short break' },
  { mode: 'unpaid', icon: Timer, label: 'Unpaid break' },
] as const;
type PresenceResponse = EmployeePresence & { breakPolicy?: EmployeeBreakPolicy };
const endpoint = '/employee-portal/presence';
const unpaidDurations = employeeUnpaidBreakDurations.map(value => ({ value, label: value === 30 ? '30 min' : value / 60 + ' hr' }));

export function EmployeePresenceControls({ user, attendanceLabel, workLocation, checkedIn, onChange }: {
  user: User; attendanceLabel: string; workLocation?: string; checkedIn: boolean; onChange: () => void;
}) {
  const [presence, setPresence] = useState<EmployeePresence>();
  const [breakPolicy, setBreakPolicy] = useState(defaultEmployeeBreakPolicy);
  const [breakMinutes, setBreakMinutes] = useState<EmployeePresenceDuration>(defaultEmployeeBreakPolicy.shortMinutes);
  const [unpaidMinutes, setUnpaidMinutes] = useState<EmployeeUnpaidBreakDuration>(30);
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
  }, [user, retry, checkedIn]);

  useEffect(() => {
    if (!presence?.endsAt) return;
    const timeout = window.setTimeout(() => {
      setPresence(current => current === presence ? { mode: 'available' } : current);
    }, Math.max(0, Date.parse(presence.endsAt) - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [presence]);

  async function choose(mode: EmployeePresenceMode, minutes?: EmployeePresenceDuration | EmployeeUnpaidBreakDuration) {
    setBusy(true);
    setError('');
    try {
      const result = await api<PresenceResponse>(user, endpoint, { mode, ...(minutes ? { minutes } : {}) });
      setPresence(result);
      if (result.breakPolicy) setBreakPolicy(result.breakPolicy);
      onChange();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save work status.');
    } finally { setBusy(false); }
  }

  const activeMode = checkedIn ? presence?.mode : 'available';
  const endsAt = presence?.mode === activeMode && presence?.endsAt && new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
  }).format(new Date(presence.endsAt)).toUpperCase();

  return <div className="employee-presence">
    <span className="employee-shift-label">Status</span>
    <div className="employee-presence-options" role="group" aria-label="Set work status">
      {/* The checkout action already shows "Checked out", so hide this copy for now. */}
      {attendanceLabel !== 'Checked out' && <div className="employee-presence-item employee-presence-item--available">
        <div className="employee-presence-option presence-available" data-selected={activeMode === 'available'}>
          <button type="button" aria-label={attendanceLabel + ', set work status to available'} aria-pressed={activeMode === 'available'}
            disabled={busy || !presence} onClick={() => void choose('available')}>
            <Laptop size={17} aria-hidden="true"/><span>{attendanceLabel}</span>
          </button>
        </div>
      </div>}
      {workLocation && <span className="employee-shift-chip employee-presence-location"><MapPin size={16} aria-hidden="true"/> {workLocation}</span>}
      {breakOptions.map(({ mode, icon: Icon, label }) => {
        const minutes = mode === 'meal' ? undefined : mode === 'break' ? breakMinutes : unpaidMinutes;
        const selected = mode === activeMode;
        const disabled = busy || !presence || !checkedIn;
        const title = selected ? 'End ' + label.toLowerCase() : !checkedIn ? 'Check in before starting a break' :
          label + ' for ' + (minutes ?? breakPolicy.mealMinutes) + (mode === 'unpaid' ? ' minutes' : ' paid minutes');
        return <div className={'employee-presence-item employee-presence-item--' + mode} key={mode}>
          <div className={'employee-presence-option presence-' + mode} data-selected={selected}>
            <button type="button" title={title} aria-pressed={selected} disabled={disabled}
              onClick={() => selected ? void choose('available') : void choose(mode, minutes)}>
              <Icon size={17} aria-hidden="true"/><span>{label}</span>
              {mode === 'meal' && <small>{breakPolicy.mealMinutes} min</small>}
            </button>
            {(mode === 'break' || mode === 'unpaid') && <div className="employee-presence-duration">
              {mode === 'break' ? <EmployeeDropdown compact label={label + ' duration'} value={breakMinutes} disabled={disabled || selected}
                options={employeePresenceDurations.map(duration => ({ value: duration, label: duration + ' min' }))}
                onChange={setBreakMinutes}/> :
                <EmployeeDropdown compact label={selected ? 'Next unpaid break duration' : label + ' duration'}
                  value={unpaidMinutes} disabled={disabled}
                  options={unpaidDurations} onChange={setUnpaidMinutes}/>}
            </div>}
          </div>
          <span className="employee-presence-end" role="status">{selected && endsAt &&
            <span><Clock3 size={12} aria-hidden="true"/> Ends {endsAt}</span>}</span>
        </div>;
      })}
    </div>
    {error && <span className="employee-presence-error" role="alert">{error} {!presence &&
      <button type="button" className="employee-text-action" onClick={() => setRetry(value => value + 1)}>Retry</button>}</span>}
  </div>;
}
