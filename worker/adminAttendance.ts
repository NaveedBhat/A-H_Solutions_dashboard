import { attendanceCalendar } from './attendanceCalendar';
import { businessDate, type Employee, type EmploymentChange } from '../shared/domain';
import { reportDayStatus, type MonthlyTeamAttendance, type LeaveRequest } from '../shared/employeeLeave';
import type { OfficeHours } from '../shared/employeePortal';
import { attendanceWorkedMinutes, type ModuleRecord } from '../shared/modules';
import { readLeavePolicy } from './employeeLeave';
import type { Database } from './database';
import { json } from './http';

export async function adminAttendanceToday(db: Database) {
  const now = new Date();
  const date = businessDate(now);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const [rows, employees, leave, policy, office] = await Promise.all([
    db.find<ModuleRecord<'attendance'>>('portal_attendance', { from: date, to: date }),
    db.all<Employee>('portalEmployees'),
    db.find<LeaveRequest>('portalEmployeeLeave', { leaveDate: date }),
    readLeavePolicy(db),
    db.get<OfficeHours>('portalMeta', 'employee-office-hours'),
  ]);
  const scheduled = office?.data.weekdays.includes(new Date(date + 'T00:00:00Z').getUTCDay()) && !policy.holidays.includes(date);
  const recorded = new Set(rows.map(row => row.input.employeeId));
  const onLeave = new Set(rows.filter(row => row.input.attendance === 'Leave').map(row => row.input.employeeId));
  for (const request of leave) {
    if (request.state === 'approved' && !recorded.has(request.employeeId)) onLeave.add(request.employeeId);
  }
  const missing = scheduled && office && time >= office.data.start ? employees
    .filter(employee => employee.status !== 'Inactive' && employee.projectId && employee.joiningDate <= date
      && !recorded.has(employee.id) && !onLeave.has(employee.id))
    .map(({ id, name, code, project }) => ({ id, name, code, project }))
    .sort((a, b) => a.name.localeCompare(b.name)) : [];
  return json({
    date, missing, missingLabel: office && time >= office.data.end ? 'No attendance recorded' : 'Missing check-in',
    checkedIn: rows.filter(row => row.attendanceClockOpen).length,
    checkedOut: rows.filter(row => !row.attendanceClockOpen && row.input.checkOut).length,
    onLeave: onLeave.size,
    needsReview: rows.filter(row => row.state === 'correction' || (row.state === 'submitted' && !row.attendanceClockOpen)).length,
  });
}

export async function adminAttendanceMonthly(db: Database, month: string) {
  const today = businessDate();
  const [year, monthNumber] = month.split('-').map(Number);
  const length = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const dates = Array.from({ length }, (_, index) => month + '-' + String(index + 1).padStart(2, '0'));
  const [employees, rows, requests, policy, office, employment] = await Promise.all([
    db.all<Employee>('portalEmployees'),
    db.find<ModuleRecord<'attendance'>>('portal_attendance', { from: month + '-01', to: month + '-31', limit: -1 }),
    db.find<LeaveRequest>('portalEmployeeLeave', { leaveMonth: month, limit: -1 }),
    readLeavePolicy(db),
    db.get<OfficeHours>('portalMeta', 'employee-office-hours'),
    db.find<EmploymentChange>('portalEmployment', { limit: -1 }),
  ]);
  const calendar = await attendanceCalendar(db, dates, office?.data ?? null, policy.holidays);
  const attendance = new Map<string, ModuleRecord<'attendance'>>();
  const leave = new Map(requests.map(request => [request.employeeId + ':' + request.date, request]));
  const recordedEmployees = new Set<string>();
  for (const row of rows) {
    if (row.localReference) continue;
    const key = row.input.employeeId + ':' + row.input.date;
    if (!attendance.has(key)) attendance.set(key, row);
    recordedEmployees.add(row.input.employeeId);
  }
  const statusHistory = new Map<string, { date: string; before?: Employee['status']; status: Employee['status'] }[]>();
  for (const change of employment.sort((a, b) => a.changedAt.localeCompare(b.changedAt))) {
    if (change.before?.status === change.after.status) continue;
    const versions = statusHistory.get(change.employeeId) ?? [];
    versions.push({ date: businessDate(new Date(change.changedAt)), before: change.before?.status, status: change.after.status });
    statusHistory.set(change.employeeId, versions);
  }
  const report: MonthlyTeamAttendance = {
    month,
    scheduleConfigured: Boolean(office),
    employees: employees.flatMap(employee => {
        if (!recordedEmployees.has(employee.id) && employee.joiningDate > dates[dates.length - 1]) return [];
        const versions = statusHistory.get(employee.id) ?? [];
        let employedDuringMonth = false;
        let currentStatus = versions[0]?.before ?? versions[0]?.status ?? employee.status;
        let changeIndex = 0;
        const counts = { Present: 0, Late: 0, 'Half Day': 0, Absent: 0, 'On Leave': 0, Holiday: 0, 'Day Off': 0 };
        let workedMinutes = 0;
        for (const date of dates) {
          const key = employee.id + ':' + date;
          const record = attendance.get(key);
          while (changeIndex < versions.length && versions[changeIndex].date <= date) {
            currentStatus = versions[changeIndex++].status;
          }
          if (currentStatus === 'Inactive' && !record) continue;
          employedDuringMonth ||= date >= employee.joiningDate || Boolean(record);
          const status = reportDayStatus({
            date, today, joiningDate: employee.joiningDate, workdays: office?.data.weekdays,
            holidays: policy.holidays, calendarDay: calendar[date], recorded: record?.input.attendance, request: leave.get(key),
          });
          if (status !== 'Pending' && status !== 'Unscheduled') counts[status]++;
          if (record) workedMinutes += attendanceWorkedMinutes(record.input) ?? 0;
        }
        const { id, name, code, project } = employee;
        return employedDuringMonth ? [{ id, name, code, project, counts, workedMinutes }] : [];
      }).sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code)),
  };
  return json(report);
}
