import type { Role, Staff } from './domain';

export const staffPortalRoles = ['admin', 'hr'] as const;
export type StaffPortalRole = typeof staffPortalRoles[number];
export const staffPortalRoleError = 'Staff sign-in is available to Admin and HR accounts only.';

export const roleNames: Record<Role, string> = {
  admin: 'Administrator',
  hr: 'HR staff',
  payroll: 'Payroll staff',
  field: 'Field staff',
};

export type StaffAccount = Staff & { email?: string };
export type StaffProject = { id: string; title: string; module: 'projects' | 'government' };
