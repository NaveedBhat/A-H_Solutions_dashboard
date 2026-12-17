import { z } from 'zod';

export const roles = ['admin', 'hr', 'payroll', 'field'] as const;
export const roleSchema = z.enum(roles);
export type Role = z.infer<typeof roleSchema>;
export type Staff = { uid: string; displayName: string; role: Role; projectIds: string[]; territories?: string[]; active: boolean; employeePortalEnabled?: boolean; pdfMode?: 'browser' | 'server' };

export const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/);
export const label = z.string().trim().min(1).max(120);
const date = z.iso.date();
const paise = z.number().int().min(0).max(100_000_000_000);

export const compensationSchema = z.discriminatedUnion('model', [
  z.object({ model: z.literal('fixed'), base: paise, housing: paise, allowances: paise }),
  z.object({ model: z.literal('target'), base: paise, incentive: paise, monthlyTarget: z.number().int().min(1).max(100_000) }),
]);

export const employeeSchema = z.object({
  code: identifier, name: label, title: label, department: label, location: label,
  manager: label, project: label, projectId: identifier.optional(), joiningDate: date, status: z.enum(['Active', 'On leave', 'Inactive']),
  phone: z.string().trim().max(32).optional(),
  email: z.union([z.email().max(254), z.literal('')]).optional(),
  dateOfBirth: z.union([date, z.literal('')]).optional(),
  emergencyContact: z.string().trim().max(32).optional(),
  compensation: compensationSchema,
});

export type Employee = z.infer<typeof employeeSchema> & { id: string; revision?: string };
export type EmploymentChange = { id: string; employeeId: string; changedAt: string; changedBy: string; before?: Employee; after: Employee };
export type ProjectAssignment = { id: string; employeeId: string; employeeName?: string; projectId: string; projectTitle: string; previousProjectId: string | null; assignedAt: string; assignedBy: string };
export type DocumentVersion = {
  version?: number; replacesId?: string; replacementId?: string; revisionReason?: string;
  supersededAt?: string; voidedAt?: string; voidedBy?: string; voidReason?: string;
};
export const documentRevisionSchema = z.object({
  action: z.enum(['reissue', 'void', 'discard', 'delete-voided']), reason: z.string().trim().min(1).max(500),
});
export const documentStatus = (record: DocumentVersion) => record.voidedAt ? 'Voided' : record.supersededAt ? 'Superseded' : 'Issued';
/** Everything an administrator can delete for good. */
export const deleteTypes = ['offers', 'employees', 'deployed-employees', 'projects', 'government', 'credentials', 'agreements', 'payslips', 'experience', 'political-survey-telecaller', 'field-survey', 'attendance', 'performance', 'reports', 'staff'] as const;
export type DeleteType = (typeof deleteTypes)[number];
export const deleteRequestSchema = z.object({ type: z.enum(deleteTypes), id: identifier, discardDraft: z.literal(true).optional(), revision: z.uuid().optional() });
export const offerDraftSchema = z.object({ employeeId: identifier, letterDate: date });
export const offerActionSchema = z.object({ action: z.enum(['submit', 'approve', 'issue', 'approve-and-issue']) });
export type OfferAction = z.infer<typeof offerActionSchema>['action'];
export type OfferState = 'draft' | 'review' | 'approved' | 'issuing' | 'issued';
export const offerReviewStates: OfferState[] = ['review', 'approved', 'issuing'];
export type Offer = DocumentVersion & {
  id: string; employee: Employee; letterDate: string; state: OfferState; template: 'offer-v1' | 'offer-v2';
  createdBy: string; createdAt: string; updatedAt: string;
  localReference?: true;
  approvedBy?: string; issuedBy?: string; issuedAt?: string; objectKey?: string; checksum?: string;
};

export function nextOfferState(state: OfferState, action: OfferAction, role: Role, payroll = false): OfferState | null {
  if (action === 'submit' && state === 'draft' && (role === 'admin' || role === 'hr')) return 'review';
  if (role !== 'admin') return null;
  if (action === 'approve' && (state === 'review' || (payroll && state === 'draft'))) return 'approved';
  if (action === 'approve-and-issue') {
    if (payroll) return null;
    if (state === 'draft' || state === 'review') return 'issuing';
  }
  if ((action === 'issue' || action === 'approve-and-issue') && (state === 'approved' || state === 'issuing' || state === 'issued')) {
    return state === 'issued' ? 'issued' : 'issuing';
  }
  return null;
}

export function documentPrimaryAction(state: OfferState, role: Role, payroll = false): OfferAction | null {
  if (state === 'issued') return null;
  if (role !== 'admin') return nextOfferState(state, 'submit', role, payroll) ? 'submit' : null;
  if (state === 'draft' || state === 'review') return payroll ? 'approve' : 'approve-and-issue';
  return 'issue';
}

export function compensationSummary(compensation: Employee['compensation']) {
  const fixed = compensation.model === 'fixed';
  const monthlyFixed = fixed ? compensation.base + compensation.housing + compensation.allowances : compensation.base;
  const monthlyIncentive = fixed ? 0 : compensation.incentive;
  return {
    monthlyFixed, monthlyIncentive, monthlyTotal: monthlyFixed + monthlyIncentive,
    annualFixed: monthlyFixed * 12, annualTotal: (monthlyFixed + monthlyIncentive) * 12,
    probationTarget: fixed ? null : Math.ceil(compensation.monthlyTarget * 0.8),
  };
}

export const formatMoney = (amount: number) => new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(amount / 100);

export const businessDate = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (name: string) => parts.find(item => item.type === name)?.value;
  return [part('year'), part('month'), part('day')].join('-');
};
