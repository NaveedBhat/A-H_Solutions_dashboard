import { z } from 'zod';
import { identifier } from './domain';

export const fieldSurveyRole = 'Political Field Survey Executive';
export const fieldSurveyMonthlySalary = 12_000;
export const surveyRoles = [fieldSurveyRole, 'Field Enumerator', 'Survey Investigator'] as const;
export const surveyPaymentBases = ['Fixed Stipend', 'Monthly Salary', 'Daily Rate', 'Per Survey'] as const;

const optionalSurveyDate = z.union([z.iso.date(), z.literal('').transform(() => undefined)]).optional();
const surveyPersonFields = {
  guardianName: z.string().trim().max(100).optional(),
  dateOfBirth: optionalSurveyDate,
};
const facilities = ['Provided', 'Not Provided', 'Candidate Arranges Independently'] as const;
const responsibility = ['Company', 'Project', 'Candidate', 'Not Applicable'] as const;
export const fieldFacilityChoices = {
  accommodation: facilities,
  accommodationCost: responsibility,
  food: facilities,
  foodArrangement: responsibility,
  localTransportation: ['Provided', 'Not Provided', 'Reimbursement', 'Not Applicable'],
  intercityTravel: ['Provided', 'Reimbursed', 'Not Provided'],
  travelPayment: ['Company', 'Project', 'Candidate', 'As Approved'],
} as const;

export const fieldSurveySchema = z.object({
  employeeId: identifier.optional(),
  employeeCode: identifier.transform(code => code.toUpperCase()).optional(),
  title: z.string().trim().min(1).max(100),
  reference: z.string().trim().min(1).max(48).regex(/^[A-Za-z0-9][A-Za-z0-9/._-]*$/),
  date: z.iso.date(),
  joiningDate: z.iso.date(),
  startDate: z.iso.date(),
  phone: z.string().trim().max(32),
  email: z.union([z.literal(''), z.email().max(120)]),
  address: z.string().trim().max(240),
  position: z.string().trim().min(1).max(70),
  engagementType: z.string().trim().max(90).optional(),
  area: z.string().trim().min(1).max(110),
  stipend: z.number().int().positive().max(100_000_000),
  paymentBasis: z.enum(surveyPaymentBases),
  ...surveyPersonFields,
  alternatePhone: z.string().trim().max(32).optional(),
  residentialCity: z.string().trim().max(100).optional(),
  residentialState: z.string().trim().max(100).optional(),
  residentialPin: z.string().trim().max(12).optional(),
  assignedState: z.string().trim().max(100).optional(),
  assignedDistrict: z.string().trim().max(100).optional(),
  reportingAuthority: z.string().trim().max(120).optional(),
  initialReviewPeriod: z.string().trim().max(120).optional(),
  reportingAddress: z.string().trim().max(240).optional(),
  accommodation: z.enum(fieldFacilityChoices.accommodation).optional(),
  accommodationCost: z.enum(fieldFacilityChoices.accommodationCost).optional(),
  food: z.enum(fieldFacilityChoices.food).optional(),
  foodArrangement: z.enum(fieldFacilityChoices.foodArrangement).optional(),
  localTransportation: z.enum(fieldFacilityChoices.localTransportation).optional(),
  intercityTravel: z.enum(fieldFacilityChoices.intercityTravel).optional(),
  travelPayment: z.enum(fieldFacilityChoices.travelPayment).optional(),
  otherAllowance: z.string().trim().max(120).optional(),
  otherBenefits: z.string().trim().max(160).optional(),
  facilityRemarks: z.string().trim().max(240).optional(),
});

export const telecallerRole = 'Political Survey Telecaller';
export const telecallerMonthlySalary = 15_000;
export const assignedSurveyLocationLabel = 'Assigned State / Region / Location';
export const defaultSurveyEngagementType = (module: SurveyLetterModule) =>
  module === 'political-survey-telecaller' ? 'Project-Based / Fixed-Term Engagement' : 'Project-Based Engagement';
export const telecallerSchema = fieldSurveySchema.pick({
  employeeId: true, employeeCode: true, title: true, reference: true, date: true, startDate: true,
  phone: true, email: true, address: true, position: true, engagementType: true, stipend: true, guardianName: true, dateOfBirth: true,
}).extend({
  assignedLocation: z.string().trim().min(1).max(110).optional(),
  projectStartDate: optionalSurveyDate,
  residentialLocality: z.string().trim().max(120).optional(),
});
export type SurveyLetterModule = 'field-survey' | 'political-survey-telecaller';
export const pendingSurveyReference = 'Assigned-on-save';
export const surveyReferencePrefix = (module: SurveyLetterModule, year: string) =>
  `AHS/${module === 'field-survey' ? 'FS' : 'PST'}/${year}-`;
export const isSurveyLetterModule = (key: string): key is SurveyLetterModule => key === 'field-survey' || key === 'political-survey-telecaller';

export type TelecallerInput = z.infer<typeof telecallerSchema>;
export type FieldSurveyInput = z.infer<typeof fieldSurveySchema>;

const dateLabel = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});
export function surveyDate(value: string) {
  return dateLabel.format(new Date(value + 'T00:00:00Z'));
}

export function telecallerTenure(startDate: string) {
  return 'Effective from ' + surveyDate(startDate) + ' until completion of the project (No Fixed End Date)';
}

export function surveyValidity(startDate: string) {
  return 'Effective from ' + surveyDate(startDate) + ' and valid until the completion of the Election Survey Project.';
}
