import type { AttendanceCalendarDay } from './employeePortal';

export const leaveTypes = ['Paid', 'Unpaid', 'Sick'] as const;
export type LeaveType = typeof leaveTypes[number];
export type LeaveRequest = {
  id: string; employeeId: string; employeeName: string; date: string; type: LeaveType;
  reason: string; state: 'pending' | 'approved' | 'rejected'; updatedAt: string; decision?: string;
};
export type LeavePolicy = { paid: number; sick: number; holidays: string[] };
// Starting company defaults. Administrators can change these before rollout.
export const defaultLeavePolicy: LeavePolicy = { paid: 12, sick: 6, holidays: [] };

export function leaveStatus(request: LeaveRequest, today: string) {
  if (request.state === 'pending' && request.date < today) return 'Auto-approved' as const;
  return request.state;
}

export const attendanceReportStatuses = ['Holiday', 'Day Off', 'Present', 'Half Day', 'Late', 'Absent', 'On Leave', 'Pending', 'Unscheduled'] as const;
export type AttendanceReportStatus = typeof attendanceReportStatuses[number];


export function reportDayStatus({
  date, today, joiningDate, workdays, holidays, recorded, request, calendarDay,
}: {
  date: string; today: string; joiningDate: string; workdays?: number[]; holidays: string[]; calendarDay?: AttendanceCalendarDay;
  recorded?: string; request?: LeaveRequest;
}): AttendanceReportStatus {
  if (recorded === 'Leave') return 'On Leave';
  if (recorded && attendanceReportStatuses.some(status => status === recorded)) return recorded as AttendanceReportStatus;
  if (date < joiningDate) return 'Unscheduled';
  if (calendarDay ? calendarDay.holiday : holidays.includes(date)) return 'Holiday';
  const scheduled = calendarDay ? calendarDay.scheduled : workdays?.includes(new Date(date + 'T00:00:00Z').getUTCDay());
  if (scheduled === false) return 'Day Off';
  if (request && request.state !== 'rejected') return leaveStatus(request, today) === 'pending' ? 'Pending' : 'On Leave';
  return date < today && scheduled ? 'Absent' : 'Unscheduled';
}

export const monthlyTeamStatuses = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave', 'Holiday', 'Day Off'] as const;
export type MonthlyTeamStatus = typeof monthlyTeamStatuses[number];
export type MonthlyTeamAttendance = {
  month: string;
  scheduleConfigured: boolean;
  employees: {
    id: string;
    name: string;
    code: string;
    project: string;
    counts: Record<MonthlyTeamStatus, number>;
    workedMinutes: number;
  }[];
};
