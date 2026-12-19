import { fieldSurveySchema, telecallerSchema } from './fieldSurvey';
import type { OfficeClockWindow } from './officeClock';
import { z } from 'zod';
import { isTlRegister } from './staffAccess';
import { identifier, label, type DocumentVersion, type Employee, type OfferState, type Role, type Staff } from './domain';

const date = z.iso.date();
const notes = z.string().trim().max(900);
export const reportRoles = ['FSC', 'TL', 'ASM'] as const;
// Keep merchant revisits available for a future release.
export const showGooglePayRevisitReports = false;
export const reportActivities = ['JioFiber activations', 'GPay merchant revisits'] as const;
export const attendanceStatuses = ['Present', 'Absent', 'Half Day', 'Late', 'Leave'] as const;
export const attendanceWorkLocations = ['Office', 'Work from home', 'Field / client site'] as const;
export type AttendanceWorkLocation = typeof attendanceWorkLocations[number];
const attendanceTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
type AttendanceTimes = {
  date: string; checkIn?: string; checkInDate?: string; checkOut?: string; checkOutDate?: string;
  unpaidBreakMinutes?: number; officeWindow?: OfficeClockWindow;
};

export function attendanceElapsedMinutes({ date, checkIn, checkInDate, checkOut, checkOutDate, officeWindow }: AttendanceTimes) {
  if (!date || !checkIn || !checkOut) return undefined;
  const start = Date.parse((checkInDate ?? date) + 'T' + checkIn + ':00+05:30');
  const end = Date.parse((checkOutDate ?? date) + 'T' + checkOut + ':00+05:30');
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined;
  const countedStart = officeWindow ? Math.max(start, officeWindow.startsAt) : start;
  const countedEnd = officeWindow ? Math.min(end, officeWindow.endsAt) : end;
  return Math.max(0, (countedEnd - countedStart) / 60_000);
}

export function attendanceWorkedMinutes(times: AttendanceTimes) {
  const elapsed = attendanceElapsedMinutes(times);
  return elapsed === undefined ? undefined : Math.max(0, elapsed - (times.unpaidBreakMinutes ?? 0));
}

export function formatWorkedHours(times: AttendanceTimes) {
  const elapsed = attendanceElapsedMinutes(times);
  const breakMinutes = times.unpaidBreakMinutes ?? 0;
  if (elapsed === undefined || breakMinutes > elapsed) return '—';
  const minutes = elapsed - breakMinutes;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

export const attendanceTimeIssue = 'Enter both times and a check-out date and time at or after check-in.';

export const attendanceBreakIssue = 'Unpaid break minutes require both times and cannot exceed the time between them.';

const nonnegative = z.number().int().min(0).max(1_000_000);
const paise = z.number().int().min(0).max(100_000_000_000);
export const payrollPeriod = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

const project = z.object({
  title: label, client: label, territory: label, manager: label, startsOn: date, endsOn: date,
  stage: z.enum(['Planning', 'Active', 'On hold', 'Completed']), notes,
}).refine(value => value.endsOn >= value.startsOn, { message: 'End date must follow the start date.' });

export const governmentAgreementRole = 'Operation Head (Government Projects)';
export const allGovernmentProjectsId = 'all-government-projects';
export const allGovernmentProjectsLabel = 'All Government Projects (A&H Solutions)';
export const pendingAgreementReference = 'Assigned-on-save';
export const jioFiberTeamLeadDesignation = 'Team Lead';
export function isJioFiberTeamLead(designation?: string) {
  const value = designation?.trim().toLowerCase();
  return value === jioFiberTeamLeadDesignation.toLowerCase() || value === 'team leader';
}
export const jioFiberRetainerRole = 'JioFiber Telecalling Retainership';
export const jioFiberRetainerDesignation = 'Telecalling Executive';
export const jioFiberRetainerWorkMode = 'Work From Home';
export const jioFiberRetainerMonthlyPaise = 1_000_000;
export const minimumVerifiedActivations = 10;
export const agreementRoles = ['Project Manager', 'Relationship Manager', 'Sales Manager', 'Full Stack Web Developer', 'HR / Talent Acquisition', 'Operation Head (Government Projects)', jioFiberRetainerRole] as const;
export type AgreementRole = typeof agreementRoles[number];
export const agreementTemplateCollection = 'portalAgreementTemplates';
export const agreementCompensationSchema = z.object({
  monthlyBase: paise, profitShare: z.number().min(0).max(100), fallback: paise, baseline: paise,
  multiplier: z.number().min(1).max(20), privateRate: paise, governmentRate: paise,
  recruitmentScope: z.enum(['both', 'private', 'government']),
  fallbackProfitPercent: z.number().min(0).max(100).optional(),
  basicSalary: paise.optional(), hraAmount: paise.optional(), specialAllowance: paise.optional(),
  pfTreatment: z.enum(['applicable', 'not applicable']).optional(),
  privateEligibleCount: nonnegative.optional(), governmentEligibleCount: nonnegative.optional(),
  monthlyActivationTarget: nonnegative.min(minimumVerifiedActivations).optional(),
  payoutNotes: notes.optional(), achievedPerformance: paise.optional(), targetGrossProfit: paise.optional(),
});
export type AgreementCompensation = z.infer<typeof agreementCompensationSchema>;
export const designationTemplateSchema = z.object({
  name: label,
  position: z.enum(agreementRoles),
  compensation: agreementCompensationSchema.omit({
    achievedPerformance: true, privateEligibleCount: true, governmentEligibleCount: true,
  }),
}).refine(({ position, compensation }) =>
  !['Project Manager', 'Relationship Manager', 'Sales Manager'].includes(position) || compensation.baseline > 0,
{ message: 'Enter a baseline greater than zero.' }).refine(({ position, compensation }) =>
  position !== jioFiberRetainerRole || (compensation.monthlyBase > 0 && Boolean(compensation.monthlyActivationTarget)),
{ message: 'Enter positive monthly compensation and a monthly activation target of at least 10.' });
export type DesignationTemplateInput = z.infer<typeof designationTemplateSchema>;
export type DesignationTemplate = DesignationTemplateInput & { id: string; createdAt: string; createdBy: string };

export const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
export const agreementParticularsSchema = z.object({
  name: label, code: identifier, joiningDate: date,
  phone: z.string().trim().max(32), email: z.union([z.email().max(254), z.literal('')]),
  address: z.string().trim().max(400), emergencyContactName: z.string().trim().max(120),
  emergencyContactNumber: z.string().trim().max(32), bloodGroup: z.enum([...bloodGroups, '']),
  dateOfBirth: z.union([date, z.literal('')]), designation: z.string().trim().max(120),
  department: z.string().trim().max(120), technicalScope: z.string().trim().max(250),
});
export type AgreementParticulars = z.infer<typeof agreementParticularsSchema>;

export function agreementParticulars(employee?: Employee): AgreementParticulars {
  return {
    name: employee?.name ?? '', code: employee?.code ?? '', joiningDate: employee?.joiningDate ?? '',
    phone: employee?.phone ?? '', email: employee?.email ?? '', address: '',
    emergencyContactName: '', emergencyContactNumber: employee?.emergencyContact ?? '',
    bloodGroup: '', dateOfBirth: employee?.dateOfBirth ?? '',
    designation: employee?.title ?? '', department: employee?.department ?? '', technicalScope: '',
  };
}

export const moduleSchemas = {
  projects: z.object({
    title: label, client: label, territory: label, manager: label,
    code: label.optional(), startsOn: date.optional(), endsOn: date.optional(),
    stage: z.enum(['Planning', 'Active', 'On hold', 'Completed']), notes,
  }).refine(value => !value.startsOn || !value.endsOn || value.endsOn >= value.startsOn,
    { message: 'End date must follow the start date.' }),
  government: project,
  credentials: z.object({ title: label, email: z.email().max(250).transform(value => value.toLowerCase()), position: z.enum(['Team Leader', 'Area Sales Manager']), projectId: identifier }),
  attendance: z.object({ employeeId: identifier, projectId: identifier, date, attendance: z.enum(attendanceStatuses), workLocation: z.enum(attendanceWorkLocations).optional(), checkIn: attendanceTime.optional(), checkInDate: date.optional(),
    officeWindow: z.object({ startsAt: z.number().int(), endsAt: z.number().int() }).refine(window => window.endsAt > window.startsAt).optional(),
    checkOut: attendanceTime.optional(), checkOutDate: date.optional(), unpaidBreakMinutes: z.number().int().min(0).max(1439).optional(), notes
  }).refine(input => (!input.checkOut && !input.checkOutDate) || attendanceElapsedMinutes(input) !== undefined,
    { message: attendanceTimeIssue, path: ['checkOut'] })
    .refine(input => (input.unpaidBreakMinutes ?? 0) <= (attendanceElapsedMinutes(input) ?? 0),
      { message: attendanceBreakIssue, path: ['unpaidBreakMinutes'] }),
  performance: z.object({ employeeId: identifier, projectId: identifier, period: payrollPeriod, target: nonnegative.min(1), completed: nonnegative, notes }),
  reports: z.object({ projectId: identifier, employeeId: identifier.optional(), date, activity: z.enum(reportActivities),
    teamRole: z.enum(reportRoles).optional(), completed: nonnegative, notes,
  }).refine(input => !input.employeeId || (input.activity === reportActivities[1] ? Boolean(input.teamRole) : !input.teamRole),
    { message: 'Select a team role for Google Pay Revisit only.' }),
  agreements: z.object({
    employeeId: identifier.optional(), particulars: agreementParticularsSchema.extend({ code: z.union([identifier, z.literal('')]) }).optional(),
    customDesignation: label.optional(), projectId: identifier.optional(), date, position: z.enum(agreementRoles),
    agreementReference: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9/._-]*$/).optional(),
    ...agreementCompensationSchema.shape,
  }).refine(value => value.employeeId || value.particulars, { message: 'Enter the employee details or select an existing employee.' })
    .refine(value => value.position === jioFiberRetainerRole || Boolean(value.projectId),
      { path: ['projectId'], message: 'Select an assigned project.' })
    .refine(value => !value.particulars || Boolean(value.particulars.code)
      || (value.position === jioFiberRetainerRole && Boolean(value.employeeId)),
      { path: ['particulars', 'code'], message: 'Enter an employee ID.' })
    .refine(value => value.position !== jioFiberRetainerRole || Boolean(value.agreementReference),
      { path: ['agreementReference'], message: 'Enter the retainership agreement reference.' })
    .refine(value => value.position !== jioFiberRetainerRole || (value.monthlyBase > 0 && Boolean(value.monthlyActivationTarget)),
      { path: ['monthlyActivationTarget'], message: 'Enter positive monthly compensation and a monthly activation target of at least 10.' }),
  payslips: z.object({
    employeeId: identifier, period: payrollPeriod, workDays: z.number().int().min(1).max(31),
    presentHalfDays: z.number().int().min(0).max(62), achieved: z.number().int().min(0).max(20000),
    deductions: paise, notes, attendanceSource: z.enum(['manual', 'approved']).default('manual'),
  }).refine(value => value.attendanceSource === 'approved' || value.presentHalfDays <= value.workDays * 2, { message: 'Days present exceed working days.' })
    .refine(value => !value.deductions || Boolean(value.notes), { message: 'Describe the additional deductions.' }),
  'field-survey': fieldSurveySchema,
  'political-survey-telecaller': telecallerSchema,
  experience: z.object({ employeeId: identifier, date, endDate: date, notes }),
} as const;

export type ModuleKey = keyof typeof moduleSchemas;
export type ModuleInput<K extends ModuleKey> = z.infer<(typeof moduleSchemas)[K]>;
export const isModule = (value: string): value is ModuleKey => Object.hasOwn(moduleSchemas, value);
export const documentModules = ['agreements', 'payslips', 'experience', 'field-survey', 'political-survey-telecaller'] as const;
export type DocumentModule = (typeof documentModules)[number];
export function isDocumentModule(value: ModuleKey): value is DocumentModule {
  return documentModules.some(key => value === key);
}
export type ModuleState = OfferState | 'active' | 'inactive' | 'submitted' | 'accepted' | 'correction';
export type PayrollRun = { id: string; state: 'open' | 'locked'; revision: string; lockedAt?: string; lockedBy?: string; count?: number; net?: number };
export const milestoneSchema = z.object({ title: label, dueOn: date, status: z.enum(['Planned', 'In progress', 'Completed']) });
export type Milestone = z.infer<typeof milestoneSchema> & { id: string };
export type ModuleRecord<K extends ModuleKey = ModuleKey> = DocumentVersion & {
  id: string; module: K; input: ModuleInput<K>; title: string; state: ModuleState; createdAt: string;
  updatedAt: string; createdBy: string; employee?: Employee; projectId?: string; projectTitle?: string;
  milestones?: Milestone[]; territory?: string;
  localReference?: true;
  reportEmployeeCode?: string;
  attendanceClockOpen?: true;
  attendanceEmployee?: { code: string; manager: string };
  accountUid?: string; revisionNote?: string; orphanAccount?: boolean;
  correction?: { input: ModuleInput<'attendance'>; requestedBy: string; requestedAt: string; previousState: 'accepted' | 'submitted' };
  attendanceIds?: string[]; payroll?: ReturnType<typeof calculatePay>; objectKey?: string; checksum?: string; template?: string;
  reviewedAt?: string; reviewedBy?: string; issuedAt?: string; issuedBy?: string;
};

// The credentials provisioner assigns this UID namespace to both field-leader titles.
export function isFieldLeader(staff: Pick<Staff, 'uid' | 'role'>) {
  return staff.role === 'field' && /^field-[a-f0-9]{40}$/.test(staff.uid);
}

export function canReadModule(key: ModuleKey, role: Role, uid = '') {
  if (key === 'attendance' && isFieldLeader({ uid, role })) return true;
  if (role === 'admin') return true;
  if (role === 'hr') return key !== 'credentials' && key !== 'payslips';
  if (role === 'payroll') return key === 'payslips';
  if (role === 'tl') return isTlRegister(key);
  return key === 'projects' || key === 'government' || key === 'reports';
}
export function canCreateModule(key: ModuleKey, role: Role) {
  if (role === 'admin') return true;
  if (role === 'hr') return ['agreements', 'experience', 'field-survey', 'political-survey-telecaller', 'attendance', 'performance'].includes(key);
  return (role === 'payroll' && key === 'payslips') || (role === 'field' && key === 'reports');
}
export function canManageEmployeesForPayroll(role: Role) {
  return role === 'admin' || role === 'payroll';
}

export function calculatePay(input: ModuleInput<'payslips'>, employee: Pick<Employee, 'compensation'>) {
  const compensation = employee.compensation;
  const fixed = compensation.model === 'fixed';
  const gross = fixed ? compensation.base + compensation.housing + compensation.allowances : compensation.base;
  // Basis points allow two decimal places of attainment. The original policy pays
  // the full base at 80% and the full incentive at 100%.
  const targetLoss = fixed || input.achieved >= 8000 ? 0 : Math.round(gross * (8000 - input.achieved) / 8000);
  const eligible = gross - targetLoss;
  const attendanceLoss = eligible - Math.round(eligible * input.presentHalfDays / (input.workDays * 2));
  const incentive = !fixed && input.achieved >= 10000 ? compensation.incentive : 0;
  const deductions = targetLoss + attendanceLoss + input.deductions;
  return { gross, targetLoss, attendanceLoss, incentive, deductions, net: Math.max(0, gross + incentive - deductions) };
}
