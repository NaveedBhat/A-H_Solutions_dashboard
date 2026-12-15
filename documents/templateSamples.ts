import type { Employee, Offer } from '../shared/domain';
import { agreementParticulars, jioFiberRetainerRole, jioFiberRetainerDesignation, jioFiberRetainerMonthlyPaise, type ModuleInput, type ModuleRecord } from '../shared/modules';

/** Made-up people used only to preview wording in the template editor. They are never stored. */
export const sampleEmployee: Employee = {
  id: 'SAMPLE-001', code: 'SAMPLE-001', name: 'Sample Employee', title: 'Operations Associate', department: 'Operations',
  location: 'Srinagar', manager: 'Sample Manager', project: 'Sample Project', joiningDate: '2026-01-05', status: 'Active',
  compensation: { model: 'fixed', base: 2_000_000, housing: 500_000, allowances: 300_000 },
};
const now = '2026-01-01T00:00:00.000Z';
export const sampleOffer: Offer = {
  id: 'sample-offer-0000-0000-000000000000', employee: sampleEmployee, letterDate: '2026-01-02', state: 'draft',
  template: 'offer-v2', createdBy: 'sample', createdAt: now, updatedAt: now,
};
function sampleModule<K extends 'agreements' | 'experience'>(module: K, input: ModuleRecord<K>['input'], title: string): ModuleRecord<K> {
  return { id: `sample-${module}-0000-0000-000000000000`, module, input, title, state: 'draft', createdAt: now, updatedAt: now, createdBy: 'sample',
    employee: sampleEmployee, projectTitle: 'Sample Project', template: module + '-v2' } as ModuleRecord<K>;
}
type AgreementRole = ModuleInput<'agreements'>['position'];

const agreementExamples: Record<AgreementRole, {
  code: string; name: string; project: string; designation: string; department: string;
  terms: Partial<ModuleInput<'agreements'>>;
}> = {
  'Project Manager': {
    code: 'AH-SAMPLE-201', name: 'Riya Sen', project: 'Broadband Customer Operations', designation: 'Project Manager',
    department: 'Service Operations', terms: { baseline: 12_000_000, multiplier: 2, profitShare: 20, fallbackProfitPercent: 15 },
  },
  'Relationship Manager': {
    code: 'AH-SAMPLE-202', name: 'Kabir Rao', project: 'Merchant Onboarding', designation: 'Relationship Manager',
    department: 'Client Services', terms: { baseline: 11_000_000, multiplier: 2.5, monthlyBase: 2_200_000, fallback: 500_000,
      achievedPerformance: 19_250_000, payoutNotes: 'Count verified activations. Exclude duplicate entries and reversals.' },
  },
  'Sales Manager': {
    code: 'AH-SAMPLE-203', name: 'Avni Verma', project: 'Retail Outreach', designation: 'Sales Manager',
    department: 'Field Sales', terms: { baseline: 9_000_000, multiplier: 2.4, monthlyBase: 2_400_000, fallback: 400_000, profitShare: 3 },
  },
  'Full Stack Web Developer': {
    code: 'AH-SAMPLE-204', name: 'Dev Patel', project: 'Operations Portal', designation: 'Software Engineer',
    department: 'IT', terms: { basicSalary: 2_200_000, hraAmount: 600_000, specialAllowance: 400_000, pfTreatment: 'applicable',
      payoutNotes: 'Monthly payment follows the standard payroll cycle after attendance approval.' },
  },
  'HR / Talent Acquisition': {
    code: 'AH-SAMPLE-205', name: 'Mira Joshi', project: 'Regional Recruitment', designation: 'Talent Acquisition Associate',
    department: 'Human Resources', terms: { privateRate: 5_000, governmentRate: 15_000, privateEligibleCount: 8, governmentEligibleCount: 3,
      payoutNotes: 'Submit the monthly candidate report with selection, onboarding and verified attendance records.' },
  },
  [jioFiberRetainerRole]: {
    code: 'AH-SAMPLE-207', name: 'Rina Shah', project: 'JioFiber Telecalling Project', designation: jioFiberRetainerDesignation,
    department: 'Telecalling', terms: { monthlyBase: jioFiberRetainerMonthlyPaise, monthlyActivationTarget: 390, agreementReference: 'AHS/JF/RET/2026-SAMPLE' },
  },
  'Operation Head (Government Projects)': {
    code: 'AH-SAMPLE-206', name: 'Ishan Mehta', project: 'Public Service Outreach', designation: 'Government Operations Head',
    department: 'Public Projects', terms: { monthlyBase: 2_800_000, profitShare: 35 },
  },
};

export function sampleAgreement(role: AgreementRole): ModuleRecord<'agreements'> {
  const example = agreementExamples[role];
  const particulars = {
    ...agreementParticulars(),
    name: example.name, code: example.code, joiningDate: '2026-10-05',
    email: example.code.toLowerCase() + '@example.test', address: '18 Example Lane, Sample District',
    phone: '+91 00000 00000', emergencyContactName: 'Example Contact', emergencyContactNumber: '+91 00000 00001',
    dateOfBirth: role === 'Full Stack Web Developer' ? '1999-05-10' : '',
    designation: example.designation, department: example.department,
    technicalScope: role === 'Full Stack Web Developer' ? 'Company websites, internal dashboards and the operations portal' : '',
  };
  return {
    id: 'sample-' + example.code.toLowerCase(), module: 'agreements', title: example.name,
    projectId: 'sample-project', projectTitle: example.project, template: 'agreements-v2',
    state: 'draft', createdAt: '2026-10-02T00:00:00.000Z', updatedAt: '2026-10-02T00:00:00.000Z', createdBy: 'sample',
    input: {
      projectId: 'sample-project', position: role, date: '2026-10-02', particulars,
      monthlyBase: 0, profitShare: 0, fallback: 0, baseline: 0, multiplier: 1, privateRate: 5_000,
      governmentRate: 15_000, recruitmentScope: 'both', ...example.terms,
    },
  };
}
export const sampleExperience = sampleModule('experience', { employeeId: 'SAMPLE-001', date: '2026-12-01', endDate: '2026-11-30', notes: '' }, 'Sample certificate');
