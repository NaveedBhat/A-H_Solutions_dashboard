import type { OfficeClockWindow } from './officeClock';
import type { AttendanceWorkLocation } from './modules';

export type EmployeePortalAccount = {
  state: 'not-invited' | 'invited' | 'active' | 'disabled';
  email?: string;
  invitationCode?: string;
};

export type EmployeePortalSession = {
  email?: string;
  code: string;
  name: string;
  title: string;
  department: string;
  manager: string;
  project: string;
  location: string;
  joiningDate: string;
  status: string;
};

export type ProfileCorrection = {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  description: string;
  state: 'pending' | 'reviewed';
  createdAt: string;
  updatedAt: string;
  reviewedBy?: string;
};

export type EmployeeAttendanceDay = {
  date: string;
  status: string;
  review: 'Pending review' | 'Approved' | 'Correction requested';
  checkIn?: string;
  checkInDate?: string;
  officeWindow?: OfficeClockWindow;
  checkOut?: string;
  checkOutDate?: string;
  minutes?: number;
  unpaidBreakMinutes?: number;
  unpaidBreak?: EmployeeUnpaidBreak;
  open: boolean;
  workLocation?: AttendanceWorkLocation;
};

export type AttendanceCalendarDay = { holiday: boolean; scheduled: boolean | null };

export type EmployeeAttendance = {
  today: string;
  serverTime: number;
  officeHours: OfficeHours | null;
  calendar?: Record<string, AttendanceCalendarDay>;
  month: string;
  assigned: boolean;
  checkInOpensAt?: number;
  checkInClosesAt?: number;
  checkInLock?: { checkedOutAt: number; opensAt: number };
  days: EmployeeAttendanceDay[];
  current?: EmployeeAttendanceDay;
};

export const employeePresenceDurations = [5, 15, 30, 60] as const;
export type EmployeePresenceDuration = typeof employeePresenceDurations[number];
export const employeeUnpaidBreakDurations = [30, 60, 90, 120] as const;
export type EmployeeUnpaidBreakDuration = typeof employeeUnpaidBreakDurations[number];
export type EmployeeUnpaidBreak = {
  elapsedMs: number;
  active?: { startsAt: number; endsAt: number };
};

export function employeeUnpaidBreakElapsed(breakTime: EmployeeUnpaidBreak, at: number) {
  const active = breakTime.active;
  return breakTime.elapsedMs + (active ? Math.max(0, Math.min(active.endsAt, at) - active.startsAt) : 0);
}

export function employeeUnpaidBreakMinutes(shift: Pick<EmployeeAttendanceDay, 'unpaidBreak' | 'unpaidBreakMinutes'>, at: number) {
  return (shift.unpaidBreakMinutes ?? 0) + (shift.unpaidBreak ? Math.floor(employeeUnpaidBreakElapsed(shift.unpaidBreak, at) / 60_000) : 0);
}

export type EmployeePresenceMode = 'available' | 'meal' | 'break' | 'unpaid';
export type EmployeePresence = { mode: EmployeePresenceMode; endsAt?: string };

export type OfficeHours = { start: string; end: string; weekdays: number[] };

export const employeeMealDurations = [15, 30, 45, 60, 90] as const;
export type EmployeeBreakPolicy = {
  mealMinutes: typeof employeeMealDurations[number];
  shortMinutes: EmployeePresenceDuration;
};
export const defaultEmployeeBreakPolicy: EmployeeBreakPolicy = { mealMinutes: 60, shortMinutes: 15 };
