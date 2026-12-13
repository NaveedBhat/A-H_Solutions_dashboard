import { EmployeeDropdown } from './EmployeeDropdown';
import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { AlarmClock, CalendarCheck, CalendarDays, CalendarMinus, CalendarOff, Check, CircleDashed, HeartPulse, Hourglass, Sparkles, Wallet, X } from 'lucide-react';
import { leaveStatus, leaveTypes, reportDayStatus, type AttendanceReportStatus, type LeavePolicy, type LeaveRequest, type LeaveType } from '../shared/employeeLeave';
import type { EmployeeAttendance } from '../shared/employeePortal';
import { api } from './client';
import { formatEmployeeTime } from './employeeTime';

export type LeaveData = { policy: LeavePolicy; requests: LeaveRequest[]; today: string };
const leaveIcons = { Paid: Wallet, Unpaid: CalendarMinus, Sick: HeartPulse };
export const statusIcons = {
  Holiday: Sparkles, 'Day Off': CalendarOff, Present: Check, 'Half Day': CircleDashed,
  Late: AlarmClock, Absent: X, 'On Leave': CalendarCheck, Pending: Hourglass, Unscheduled: CalendarMinus,
};
export function attendanceTone(status: string) {
  return status.toLowerCase().replaceAll(' ', '-');
}
const leaveDateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const leaveDecisionIcons = { pending: Hourglass, approved: Check, rejected: X, 'Auto-approved': Check };
const endpoint = '/employee-portal/leave';

export function useEmployeeLeave(user: User) {
  const [data, setData] = useState<LeaveData>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    setError('');
    void api<LeaveData>(user, endpoint).then(value => { if (live) setData(value); },
      (failure: Error) => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [user, revision]);
  return { data, error, refresh: () => setRevision(value => value + 1) };
}

export function EmployeeLeavePage({ user, leave }: { user: User; leave: ReturnType<typeof useEmployeeLeave> }) {
  const { data, error, refresh } = leave;
  const [type, setType] = useState<LeaveType>('Paid');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setFailure('');
    setMessage('');
    try {
      await api(user, endpoint, { type, date: fields.get('date'), reason: fields.get('reason') });
      form.reset();
      setMessage('Leave request submitted.');
      refresh();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Could not submit leave.');
    } finally { setBusy(false); }
  }

  const reserved = (kind: LeaveType) => data?.requests.filter(request =>
    request.type === kind && request.state !== 'rejected' && request.date.slice(0, 4) === data.today.slice(0, 4)).length ?? 0;
  return <div className="employee-leave-layout">
    {error && <p className="employee-feedback" role="alert">{error} <button type="button" onClick={refresh}>Retry</button></p>}
    <div className="employee-leave-balances">{leaveTypes.map(kind => {
      const Icon = leaveIcons[kind];
      const allocation = kind === 'Paid' ? data?.policy.paid : kind === 'Sick' ? data?.policy.sick : undefined;
      return <section key={kind} className="employee-panel employee-leave-balance" data-leave-type={kind}>
        <header><span className="employee-panel-icon"><Icon size={18} aria-hidden="true"/></span><h2>{kind} leave</h2></header>
        {data && (allocation === undefined
          ? <p className="employee-leave-balance-value">By approval</p>
          : <p><strong className="employee-leave-balance-value">{Math.max(0, allocation - reserved(kind))}</strong> of {allocation} days available this year</p>)}
      </section>;
    })}</div>
    <section className="employee-panel">
      <header><span className="employee-panel-icon"><CalendarCheck size={18}/></span><h2>Request leave</h2></header>
      <form className="employee-leave-form" onSubmit={submit}>
        <label><span className="employee-leave-field-label">Leave date</span><input type="date" name="date" min={data?.today} required/></label>
        <EmployeeDropdown label="Leave type" value={type} disabled={busy} onChange={setType}
          options={leaveTypes.map(kind => ({ value: kind, label: kind, icon: leaveIcons[kind] }))}/>
        <label className="employee-leave-reason">Reason<textarea name="reason" rows={3} maxLength={500} placeholder="Briefly describe why you need leave" required/></label>
        <button className="button primary" disabled={busy || !data}>{busy ? 'Submitting…' : 'Submit request'}</button>
      </form>
      {message && <p role="status">{message}</p>}
      {failure && <p role="alert" className="error">{failure}</p>}
    </section>
    <section className="employee-panel">
      <header><span className="employee-panel-icon"><CalendarDays size={18}/></span><h2>Leave history</h2></header>
      {data?.requests.length ? <ul className="employee-leave-list">{data.requests.map(item => {
        const TypeIcon = leaveIcons[item.type];
        const status = leaveStatus(item, data.today);
        const DecisionIcon = leaveDecisionIcons[status];
        return <li key={item.id} data-leave-type={item.type}>
          <div className="employee-leave-entry">
            <span className="employee-leave-entry-icon"><TypeIcon size={17} aria-hidden="true"/></span>
            <div>
              <strong>{item.type} leave</strong>
              <time dateTime={item.date}>{leaveDateFormat.format(new Date(item.date + 'T00:00:00Z'))}</time>
            </div>
            <span className="employee-leave-decision" data-decision={status}><DecisionIcon size={14} aria-hidden="true"/> {status}</span>
          </div>
          {item.decision && <p className="employee-leave-decision-note">{item.decision}</p>}
        </li>;
      })}</ul> : <p className="employee-leave-empty">{data ? 'No leave requests yet.' : 'Loading leave requests…'}</p>}
    </section>
  </div>;
}

export function EmployeeAttendanceReport({ attendance, leave, joiningDate }: {
  attendance: EmployeeAttendance; leave: LeaveData; joiningDate: string;
}) {
  const [filter, setFilter] = useState<AttendanceReportStatus | ''>('');
  const [year, month] = attendance.month.split('-').map(Number);
  const recorded = new Map(attendance.days.map(day => [day.date, day]));
  const requested = new Map(leave.requests.map(item => [item.date, item]));
  const days = Array.from({ length: new Date(Date.UTC(year, month, 0)).getUTCDate() }, (_, index) => {
    const date = attendance.month + '-' + String(index + 1).padStart(2, '0');
    const day = recorded.get(date);
    const request = requested.get(date);
    const status = reportDayStatus({
      date, today: attendance.today, joiningDate, workdays: attendance.officeHours?.weekdays,
      holidays: leave.policy.holidays, calendarDay: attendance.calendar?.[date], recorded: day?.status, request,
    });
    return { date, day, request, status };
  });
  const late = days.filter(day => day.status === 'Late').length;
  const worked = days.reduce((sum, row) => sum + (row.day?.minutes ?? 0), 0);
  return <section className="employee-panel employee-month-report">
    <header><span className="employee-panel-icon"><CalendarDays size={18}/></span><h2>Monthly attendance report</h2></header>
    <dl className="employee-report-totals">
      <div><dt>Time worked</dt><dd>{Math.floor(worked / 60)}h {worked % 60}m</dd></div>
      <div><dt>Late marks</dt><dd>{late}</dd></div>
      <div><dt>Day-off equivalents for review</dt><dd>{Math.floor(late / 3)}</dd></div>
    </dl>
    <div className="employee-report-filters" role="group" aria-label="Filter attendance report">
      <button type="button" className="employee-report-filter all-days" aria-pressed={!filter} onClick={() => setFilter('')}>
        <CalendarDays size={17} aria-hidden="true"/><span>All days</span><strong>{days.length}</strong>
      </button>
      {(Object.keys(statusIcons) as AttendanceReportStatus[]).map(status => {
        const Icon = statusIcons[status];
        return <button key={status} type="button" className={'employee-report-filter ' + attendanceTone(status)}
          aria-pressed={status === filter} onClick={() => setFilter(status)}>
          <Icon size={17} aria-hidden="true"/><span>{status}</span><strong>{days.filter(day => day.status === status).length}</strong>
        </button>;
      })}
    </div>
    <div className="employee-report-table"><table aria-label="Daily attendance">
      <thead><tr><th scope="col">Date</th><th scope="col">Status</th><th scope="col">In</th><th scope="col">Out</th><th scope="col">Worked</th></tr></thead>
      <tbody>{days.filter(row => !filter || row.status === filter).map(({ date, day, status, request }) => {
        const Icon = statusIcons[status];
        return <tr key={date}>
          <th scope="row"><time dateTime={date}>{date}</time></th>
          <td><span className={'employee-report-status ' + attendanceTone(status)}><Icon size={13} aria-hidden="true"/> {status}{status === 'On Leave' && request ? ' · ' + request.type : ''}</span></td>
          <td className="employee-report-metric metric-in"><span aria-hidden="true">In</span>{formatEmployeeTime(day?.checkIn)}</td>
          <td className="employee-report-metric metric-out"><span aria-hidden="true">Out</span>{formatEmployeeTime(day?.checkOut)}</td>
          <td className="employee-report-metric metric-worked"><span aria-hidden="true">Worked</span>{day?.minutes === undefined ? '—' : Math.floor(day.minutes / 60) + 'h ' + day.minutes % 60 + 'm'}</td>
        </tr>;
      })}</tbody></table></div>
  </section>;
}
