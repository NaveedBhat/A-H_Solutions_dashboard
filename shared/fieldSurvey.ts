import { z } from 'zod';
import { identifier } from './domain';

export const surveyRoles = ['Field Enumerator', 'Survey Investigator'] as const;
export const surveyPaymentBases = ['Fixed Stipend', 'Monthly Salary', 'Daily Rate', 'Per Survey'] as const;

export const fieldSurveySchema = z.object({
  employeeId: identifier.optional(),
  title: z.string().trim().min(1).max(100),
  reference: z.string().trim().min(1).max(48).regex(/^[A-Za-z0-9][A-Za-z0-9/._-]*$/),
  date: z.iso.date(),
  joiningDate: z.iso.date(),
  startDate: z.iso.date(),
  phone: z.string().trim().max(32),
  email: z.union([z.literal(''), z.email().max(120)]),
  address: z.string().trim().max(240),
  position: z.string().trim().min(1).max(70),
  area: z.string().trim().min(1).max(110),
  stipend: z.number().int().positive().max(100_000_000),
  paymentBasis: z.enum(surveyPaymentBases),
});

export const telecallerRole = 'Political Survey Telecaller';
export const telecallerSchema = fieldSurveySchema.omit({ joiningDate: true, area: true, paymentBasis: true });
export type SurveyLetterModule = 'field-survey' | 'political-survey-telecaller';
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
