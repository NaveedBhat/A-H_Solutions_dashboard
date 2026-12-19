import { z } from 'zod';

export const roles = ['admin', 'hr', 'tl', 'payroll', 'field'] as const;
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

export const engagementPayLabels = {
  'target-linked': 'Target-linked pay', retainer: 'Retainer', stipend: 'Fixed stipend', 'monthly-salary': 'Monthly salary',
  'daily-rate': 'Daily rate', 'per-survey': 'Per survey',
} as const;
export const engagementPaySchema = z.discriminatedUnion('model', [
  z.object({ model: z.literal('target-linked'), amount: paise.min(1), target: z.number().int().min(1).max(100_000) }),
  z.object({ model: z.literal('retainer'), amount: paise.min(1), target: z.number().int().min(1).max(100_000).optional() }),
  z.object({ model: z.enum(['stipend', 'monthly-salary', 'daily-rate', 'per-survey']), amount: paise.min(1), target: z.never().optional() }),
]);
export type EngagementPay = z.infer<typeof engagementPaySchema>;

export const employeeSchema = z.object({
  code: identifier, name: label, title: label, department: label, location: label,
  manager: label, project: label, projectId: identifier.optional(), joiningDate: date, status: z.enum(['Active', 'On leave', 'Inactive']),
  phone: z.string().trim().max(32).optional(),
  email: z.union([z.email().max(254), z.literal('')]).optional(),
  dateOfBirth: z.union([date, z.literal('')]).optional(),
  emergencyContact: z.string().trim().max(32).optional(),
  compensation: compensationSchema, manualEngagementPay: engagementPaySchema.optional(),
});

export type Employee = z.infer<typeof employeeSchema> & { id: string; revision?: string };
export type DirectoryEmployee = Employee & { engagementPay?: { model: EngagementPay['model']; amount: number; target?: number | null } };

export type EmploymentChange = { id: string; employeeId: string; changedAt: string; changedBy: string; before?: Employee; after: Employee };
export type ProjectAssignment = { id: string; employeeId: string; employeeName?: string; projectId: string; projectTitle: string; previousProjectId: string | null; assignedAt: string; assignedBy: string };
export type DocumentVersion = {
  version?: number; replacesId?: string; replacementId?: string; revisionReason?: string;
  supersededAt?: string; voidedAt?: string; voidedBy?: string; voidReason?: string;
};
export const documentRevisionSchema = z.object({
  action: z.enum(['reissue', 'void', 'discard', 'delete-voided']), reason: z.string().trim().min(1).max(500),
});
export const isDocumentHistory = (record: DocumentVersion) => Boolean(record.voidedAt || record.supersededAt || record.replacementId);
export const documentStatus = (record: DocumentVersion) => record.voidedAt ? 'Voided' : record.supersededAt ? 'Previous version' : 'Issued';
/** Everything an administrator can delete for good. */
export const deleteTypes = ['offers', 'employees', 'deployed-employees', 'projects', 'government', 'credentials', 'agreements', 'payslips', 'experience', 'political-survey-telecaller', 'field-survey', 'attendance', 'performance', 'reports', 'staff'] as const;
export type DeleteType = (typeof deleteTypes)[number];
export const deleteRequestSchema = z.object({ type: z.enum(deleteTypes), id: identifier, discardDraft: z.literal(true).optional(), revision: z.uuid().optional() });
export const offerEngagementLabels = {
  retainer: { title: 'Retainer Offer Letter', amountLabel: 'Monthly retainer (INR)', unit: 'per month' },
  stipend: { title: 'Stipend Offer Letter', amountLabel: 'Total stipend (INR)', unit: 'fixed total' },
  'daily-rate': { title: 'Daily Rate Offer Letter', amountLabel: 'Rate per day (INR)', unit: 'per day' },
  'per-survey': { title: 'Per-Survey Offer Letter', amountLabel: 'Rate per survey (INR)', unit: 'per completed survey' },
} as const;

const offerEngagementNote = z.string().trim().min(1).max(500);
const offerEngagementSchema = z.object({
  model: z.enum(['retainer', 'stipend', 'daily-rate', 'per-survey']),
  amount: paise.min(1), endDate: date.optional(), scope: offerEngagementNote.optional(),
  endsOn: z.enum(['date', 'completion']).optional(), paymentSchedule: offerEngagementNote.optional(),
  paymentCondition: offerEngagementNote.optional(), approver: label.optional(),
  retainerBasis: z.enum(['fixed', 'target']).optional(), monthlyTarget: z.number().int().min(1).max(100_000).optional(),
  belowTarget: offerEngagementNote.optional(), partialDay: offerEngagementNote.optional(),
  surveyCap: z.number().int().min(1).max(100_000).optional(),
});
export type OfferEngagement = z.infer<typeof offerEngagementSchema>;

export function offerEngagementUnit(engagement: OfferEngagement) {
  return engagement.model === 'retainer' && engagement.retainerBasis === 'target'
    ? 'per month at target' : offerEngagementLabels[engagement.model].unit;
}

export const newOfferEngagementSchema = offerEngagementSchema.extend({
  scope: offerEngagementNote, paymentSchedule: offerEngagementNote, endsOn: z.enum(['date', 'completion']),
}).superRefine((terms, ctx) => {
  const requireField = (condition: unknown, path: keyof OfferEngagement, message: string) => {
    if (!condition) ctx.addIssue({ code: 'custom', path: [path], message });
  };
  if (terms.endsOn === 'date') requireField(terms.endDate, 'endDate', 'Enter the engagement end date.');
  else requireField(!terms.endDate, 'endDate', 'An engagement ending on completion has no fixed end date.');
  if (terms.model === 'retainer') {
    requireField(terms.retainerBasis, 'retainerBasis', 'Choose the retainer basis.');
    if (terms.retainerBasis === 'target') {
      requireField(terms.monthlyTarget, 'monthlyTarget', 'Enter the monthly target.');
      requireField(terms.paymentCondition, 'paymentCondition', 'Describe what counts toward the monthly target.');
      requireField(terms.approver, 'approver', 'Enter who verifies the target.');
      requireField(terms.belowTarget, 'belowTarget', 'Describe the payment below target.');
    }
  } else {
    requireField(terms.paymentCondition, 'paymentCondition', 'Describe what qualifies for payment.');
    if (terms.model !== 'stipend') requireField(terms.approver, 'approver', 'Enter who approves the work.');
  }
});

const offerEmployeeDetails = employeeSchema.omit({ projectId: true, status: true, manualEngagementPay: true });
export const offerDraftSchema = z.object({ letterDate: date, engagement: newOfferEngagementSchema.optional() }).and(z.union([
  z.object({ employeeId: identifier, employee: z.never().optional(), terms: offerEmployeeDetails.omit({ code: true }).optional() }),
  z.object({ employeeId: z.never().optional(), employee: offerEmployeeDetails, terms: z.never().optional() }),
])).refine(draft => !draft.engagement || Boolean(draft.employee ?? draft.terms), {
  path: ['engagement'], message: 'Enter the offer terms for this engagement.',
}).refine(draft => !draft.engagement?.endDate || draft.engagement.endDate >= ((draft.employee ?? draft.terms)?.joiningDate ?? ''), {
  path: ['engagement', 'endDate'], message: 'The end date must be on or after the start date.',
});
export const offerActionSchema = z.object({ action: z.enum(['submit', 'approve', 'issue', 'approve-and-issue']) });
export type OfferAction = z.infer<typeof offerActionSchema>['action'];
export type OfferState = 'draft' | 'review' | 'approved' | 'issuing' | 'issued';
export const offerReviewStates: OfferState[] = ['review', 'approved', 'issuing'];
export type Offer = DocumentVersion & {
  id: string; employee: Employee; letterDate: string; state: OfferState; template: 'offer-v1' | 'offer-v2';
  createdBy: string; createdAt: string; updatedAt: string;
  engagement?: OfferEngagement;
  localReference?: true;
  employeePending?: true;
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
