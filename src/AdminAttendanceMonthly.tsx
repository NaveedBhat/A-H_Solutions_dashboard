import { useState } from 'react';
import type { User } from 'firebase/auth';
import { downloadCsv } from './csv';
import { Clock3, Download } from 'lucide-react';
import { businessDate } from '../shared/domain';
import { monthlyTeamStatuses, type MonthlyTeamAttendance } from '../shared/employeeLeave';
import { attendanceTone, statusIcons } from './EmployeeLeavePage';
import { useLoad } from './ui';

export function AdminAttendanceMonthly({ user, revision }: { user: User; revision: number }) {
  const currentMonth = businessDate().slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [search, setSearch] = useState('');
  const { data, error } = useLoad<MonthlyTeamAttendance>(user,
    '/modules/attendance/monthly?' + new URLSearchParams({ month, refresh: String(revision) }));
  const matchingMonth = data?.month === month ? data : undefined;
  const employees = matchingMonth?.employees.filter(employee =>
    [employee.name, employee.code, employee.project].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="panel admin-attendance-monthly" aria-labelledby="admin-attendance-month-title">
    <header className="panel-title"><div>
      <h2 id="admin-attendance-month-title">Monthly team attendance</h2>
      <p>Daily statuses and recorded work time for the selected month.</p>
    </div><button type="button" className="button" disabled={Boolean(error) || !employees?.length} onClick={() => {
      if (!employees?.length) return;
      downloadCsv(`AH-monthly-attendance-${month}.csv`, [
        ['Month', 'Employee ID', 'Employee', 'Project', ...monthlyTeamStatuses, 'Worked hours'],
        ...employees.map(employee => [month, employee.code, employee.name, employee.project,
          ...monthlyTeamStatuses.map(status => employee.counts[status]), employee.workedMinutes / 60]),
      ]);
    }}><Download size={16} aria-hidden="true"/> Download CSV</button></header>
    <div className="admin-attendance-filters">
      <label>Month<input type="month" aria-label="Report month" required value={month} max={currentMonth}
        onChange={event => { if (event.currentTarget.validity.valid && event.currentTarget.value) setMonth(event.currentTarget.value); }}/></label>
      <label>Employee or project<input type="search" value={search} onChange={event => setSearch(event.target.value)}
        placeholder="Search name, ID or project"/></label>
    </div>
    {error ? <p className="empty" role="alert">{error}</p> : !employees ? <p className="empty" role="status">Loading monthly attendance…</p> :
      <>
        {!matchingMonth?.scheduleConfigured && <p className="admin-attendance-month-note">Set office hours to include scheduled days off and absences.</p>}
        {employees.length ? <div className="table-wrap stack"><table className="admin-attendance-month-table">
          <thead><tr><th scope="col">Employee</th>
            {monthlyTeamStatuses.map(status => <th scope="col" key={status}>{status === 'On Leave' ? 'Leave' : status}</th>)}
            <th scope="col">Worked hours</th>
          </tr></thead>
          <tbody>{employees.map(employee => <tr key={employee.id}>
            <th scope="row"><strong>{employee.name}</strong><small>{employee.code}{employee.project && ' · ' + employee.project}</small></th>
            {monthlyTeamStatuses.map(status => {
              const Icon = statusIcons[status];
              return <td key={status} data-label={status === 'On Leave' ? 'Leave' : status}
                className={'team-attendance-metric ' + attendanceTone(status)}>
                <Icon size={15} aria-hidden="true"/><strong>{employee.counts[status]}</strong>
              </td>;
            })}
            <td className="team-attendance-metric worked" data-label="Worked hours">
              <Clock3 size={15} aria-hidden="true"/><strong>{Math.floor(employee.workedMinutes / 60)}h {Math.floor(employee.workedMinutes % 60)}m</strong>
            </td>
          </tr>)}</tbody>
        </table></div> : <p className="empty">{search.trim() ? 'No employees match this search.' : 'No employees to report for this month.'}</p>}
      </>}
  </section>;
}
