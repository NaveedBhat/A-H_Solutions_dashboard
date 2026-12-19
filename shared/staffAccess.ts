import type { Role, Staff } from './domain';

export const staffPortalRoles = ['admin', 'hr', 'tl'] as const;
export type StaffPortalRole = typeof staffPortalRoles[number];
export const staffPortalRoleError = 'Staff sign-in is available to Admin, HR, and TL accounts only.';

export const isStaffPortalRole = (role: Role): role is StaffPortalRole =>
  staffPortalRoles.some(value => value === role);

export const staffPortalTabs: Record<StaffPortalRole, string> = { admin: 'Admin', hr: 'HR', tl: 'TL' };
export const tlRegisters = ['attendance', 'performance', 'reports'] as const;
export const isTlRegister = (key: string) => tlRegisters.some(register => register === key);
export const canViewLeaveRequests = (role: Role) => role === 'admin' || role === 'tl';

export const roleNames: Record<Role, string> = {
  admin: 'Administrator',
  hr: 'HR staff',
  tl: 'TL',
  payroll: 'Payroll staff',
  field: 'Field staff',
};

export type StaffAccount = Staff & { email?: string };
export type StaffProject = { id: string; title: string; module: 'projects' | 'government' };
