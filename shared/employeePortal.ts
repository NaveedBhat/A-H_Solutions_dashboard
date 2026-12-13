import type { AttendanceWorkLocation } from './modules';

export type EmployeePortalAccount = {
  state: 'not-invited' | 'invited' | 'active' | 'disabled';
  email?: string;
  invitationCode?: string;
};

export type EmployeePortalSession = {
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

export type EmployeeAttendanceDay = {
  date: string;
  status: string;
  review: 'Pending review' | 'Approved' | 'Correction requested';
  checkIn?: string;
  checkOut?: string;
  checkOutDate?: string;
  minutes?: number;
  open: boolean;
  workLocation?: AttendanceWorkLocation;
};

export type EmployeeAttendance = {
  today: string;
  month: string;
  assigned: boolean;
  days: EmployeeAttendanceDay[];
  current?: EmployeeAttendanceDay;
};
