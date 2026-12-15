export type AgreementCategory = 'standard' | 'government';

export type { AgreementRole } from '../shared/modules';

export type HRProjectScope = 'both' | 'private' | 'government';

export interface Agreement {
  id: string;
  agreementCategory: AgreementCategory;
  employeeDocId?: string;
  employeeId: string;
  employeeName: string;
  dob?: string;
  phone: string;
  email: string;
  address: string;
  emergencyContactName: string;
  emergencyContactNumber: string;
  bloodGroup: string;
  projectName: string;
  technicalScope?: string;
  agreementRole: string;
  designation?: string;
  department?: string;
  salaryAmount: number;
  agreementReference?: string;
  monthlyActivationTarget?: number;
  basicSalary?: number;
  hraAmount?: number;
  specialAllowance?: number;
  pfApplicable?: boolean;
  salaryNotes?: string;
  profitSharePercent: number;
  fallbackProfitPercent?: number;
  fallbackSalaryAmount?: number;
  baselineGrossProfit?: number;
  targetMultiplier?: number;
  targetGrossProfit?: number;
  achievedPerformance?: number;
  // HR / Talent Acquisition per-candidate recruitment payout fields
  hrProjectScope?: HRProjectScope;
  hrPrivatePayoutRate?: number;
  hrGovPayoutRate?: number;
  hrPrivateEligibleCount?: number;
  hrGovEligibleCount?: number;
  joiningDate: string;
  issueDate: string;
  generatedBy: string;
  createdAt: string;
  updatedAt?: string;
}
