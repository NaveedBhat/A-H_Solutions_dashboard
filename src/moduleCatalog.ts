import { agreementRoles, jioFiberRetainerRole, type ModuleKey, type ModuleRecord } from '../shared/modules';
import { businessDate, formatMoney } from '../shared/domain';

export type Field = {
  key: string; label: string; type?: 'date' | 'month' | 'text' | 'number' | 'money' | 'percent' | 'notes' | 'employee' | 'project';
  choices?: readonly string[]; optional?: boolean; initial?: string | number; min?: number; max?: number;
  roles?: readonly string[];
};
type ModuleDisplay = { title: string; description: string; create: string; fields: Field[]; columns: { key: string; label: string }[] };

const employees: Field = { key: 'employeeId', label: 'Employee', type: 'employee' };
const project: Field = { key: 'projectId', label: 'Project', type: 'project' };
const date: Field = { key: 'date', label: 'Date', type: 'date' };
const notes: Field = { key: 'notes', label: 'Notes', type: 'notes', optional: true };
const period: Field = { key: 'period', label: 'Period', type: 'month' };
const projectFields: Field[] = [
  { key: 'title', label: 'Project name' }, { key: 'client', label: 'Client or agency' },
  { key: 'territory', label: 'Territory or districts' }, { key: 'manager', label: 'Project manager' },
  { key: 'startsOn', label: 'Starts on', type: 'date' }, { key: 'endsOn', label: 'Ends on', type: 'date' },
  { key: 'stage', label: 'Stage', choices: ['Planning', 'Active', 'On hold', 'Completed'] }, notes,
];
const projectColumns = [
  { key: 'client', label: 'Client' }, { key: 'territory', label: 'Territory' }, { key: 'stage', label: 'Stage' },
];
const amount = (key: string, label: string, initial: number, roles?: readonly string[]): Field =>
  ({ key, label, type: 'money', initial, min: 0, max: 1_000_000_000, roles });
const targetPayoutRoles = ['Relationship Manager', 'Sales Manager'];
const management = ['Project Manager', ...targetPayoutRoles];
const developerRole = ['Full Stack Web Developer'];

export const moduleCatalog: Record<ModuleKey, ModuleDisplay> = {
  projects: {
    title: 'Projects', description: 'Create and manage operational programs such as Jio Fiber, Google Pay Revisit, and regional deployments.', create: 'Add Project',
    fields: projectFields, columns: projectColumns,
  },
  government: {
    title: 'Government projects', description: 'Manage public programs, district coverage, and project assignments.',
    create: 'New government project', fields: projectFields, columns: projectColumns,
  },
  credentials: {
    title: 'TL / ASM Credentials', description: 'Provision field accounts and manage their access to assigned projects.',
    create: 'Provision account',
    fields: [
      { key: 'title', label: 'Full name' }, { key: 'email', label: 'Work email' },
      { key: 'position', label: 'Field role', choices: ['Team Leader', 'Area Sales Manager'] }, project,
    ],
    columns: [{ key: 'email', label: 'Email' }, { key: 'position', label: 'Field role' }, { key: 'project', label: 'Project' }],
  },
  attendance: {
    title: 'Daily attendance', description: 'Log and review daily employee attendance by project and reporting manager.',
    create: 'Record attendance',
    fields: [employees, project, date, { key: 'checkIn', label: 'Check-In Time' }, { key: 'checkOutDate', label: 'Check-Out Date' }, { key: 'checkOut', label: 'Check-Out Time' }, { key: 'unpaidBreakMinutes', label: 'Unpaid Break (Minutes)' }, { key: 'attendance', label: 'Attendance Status', choices: ['Present', 'Absent', 'Half Day', 'Late', 'Leave'] }, notes],
    columns: [{ key: 'date', label: 'Date' }, { key: 'project', label: 'Project' }, { key: 'checkIn', label: 'Check-In Time' }, { key: 'checkOutDate', label: 'Check-Out Date' }, { key: 'checkOut', label: 'Check-Out Time' }, { key: 'attendance', label: 'Attendance' }],
  },
  performance: {
    title: 'Performance tracking', description: 'Record targets and review verified performance by period.',
    create: 'Record performance',
    fields: [employees, project, period, { key: 'target', label: 'Target', type: 'number', min: 1 }, { key: 'completed', label: 'Completed', type: 'number', min: 0 }, notes],
    columns: [{ key: 'period', label: 'Period' }, { key: 'project', label: 'Project' }, { key: 'achievement', label: 'Achievement' }],
  },
  reports: {
    title: 'Jio Fiber & GPay Reports', description: 'Submit and review JioFiber activations and GPay merchant revisits.',
    create: 'New field report',
    fields: [project, date, { key: 'activity', label: 'Activity', choices: ['JioFiber activations', 'GPay merchant revisits'] }, { key: 'completed', label: 'Completed', type: 'number', min: 0 }, notes],
    columns: [{ key: 'date', label: 'Date' }, { key: 'project', label: 'Project' }, { key: 'completed', label: 'Completed' }],
  },
  agreements: {
    title: 'Agreements', description: 'Review employment and government executive agreements before issuing them.',
    create: 'New employee agreement',
    fields: [
      employees, { ...project, label: 'Assigned Project' }, { ...date, label: 'Issue Date' },
      { key: 'position', label: 'Agreement role', choices: agreementRoles },
      amount('monthlyBase', 'Target payout (INR)', 0, [...targetPayoutRoles, 'Operation Head (Government Projects)']),
      { ...amount('basicSalary', 'Basic / base salary (INR)', 7000, developerRole), optional: true },
      { ...amount('hraAmount', 'Housing allowance / HRA (INR)', 0, developerRole), optional: true },
      { ...amount('specialAllowance', 'Special allowance (INR)', 0, developerRole), optional: true },
      { key: 'pfTreatment', label: 'Provident Fund (PF)', choices: ['not applicable', 'applicable'], roles: developerRole },
      amount('baseline', 'Baseline gross profit (INR)', 100000, management),
      { key: 'multiplier', label: 'Target multiplier', type: 'number', initial: 2, min: 1, max: 20, roles: management },
      { key: 'profitShare', label: 'Maximum net profit share at target (%)', type: 'number', initial: 0, min: 0, max: 100, roles: management },
      amount('fallback', 'Fallback salary (INR)', 0, targetPayoutRoles),
      { ...amount('targetGrossProfit', 'Agreed target override (INR)', 0, ['Relationship Manager']), initial: '', optional: true },
      { ...amount('achievedPerformance', 'Achieved performance (INR, optional)', 0, targetPayoutRoles), initial: '', optional: true },
      { key: 'fallbackProfitPercent', label: 'Fallback profit share above 1× (%)', type: 'number', initial: 15, min: 0, max: 100, roles: ['Project Manager'] },
      { key: 'monthlyActivationTarget', label: 'Monthly Target (Enter Custom Number)', type: 'number', initial: '', min: 1, optional: true, roles: [jioFiberRetainerRole] },
      { ...notes, key: 'payoutNotes', label: 'Compensation or payout notes' },
      { key: 'recruitmentScope', label: 'Recruitment scope', choices: ['both', 'private', 'government'], roles: ['HR / Talent Acquisition'] },
      amount('privateRate', 'Private placement rate (INR)', 50, ['HR / Talent Acquisition']),
      amount('governmentRate', 'Government placement rate (INR)', 150, ['HR / Talent Acquisition']),
      { key: 'privateEligibleCount', label: 'Private candidates eligible after 45 days', type: 'number', initial: 0, min: 0, roles: ['HR / Talent Acquisition'] },
      { key: 'governmentEligibleCount', label: 'Government candidates eligible after 45 days', type: 'number', initial: 0, min: 0, roles: ['HR / Talent Acquisition'] },
    ],
    columns: [{ key: 'employeeCode', label: 'Employee ID' }, { key: 'position', label: 'Agreement role' }, { key: 'project', label: 'Project' }, { key: 'date', label: 'Issue date' }],
  },
  payslips: {
    title: 'Payslips', description: 'Calculate a monthly payslip, lock it through approval, and archive the issued PDF.',
    create: 'Draft payslip',
    fields: [
      employees, period,
      { key: 'workDays', label: 'Working days', type: 'number', initial: 26, min: 1, max: 31 },
      { key: 'attendanceSource', label: 'Attendance source', choices: ['manual', 'approved'] },
      { key: 'presentHalfDays', label: 'Days present', type: 'number', initial: 26, min: 0, max: 31 },
      { key: 'achieved', label: 'Target achieved (%)', type: 'percent', initial: 100, min: 0, max: 200 },
      amount('deductions', 'Additional deductions (INR)', 0),
      { ...notes, label: 'Deduction reason' },
    ],
    columns: [{ key: 'period', label: 'Period' }, { key: 'net', label: 'Net pay' }],
  },
  'political-survey-telecaller': {
    title: 'Political Survey Telecaller',
    description: 'Prepare open-ended project engagement letters with a fixed monthly salary for neutral public opinion and review calling.',
    create: 'New letter',
    fields: [amount('stipend', 'Fixed monthly salary', 0)],
    columns: [{ key: 'reference', label: 'Reference' }, { key: 'position', label: 'Role' },
      { key: 'startDate', label: 'Start date' }, { key: 'stipend', label: 'Fixed monthly salary' }, { key: 'date', label: 'Issue date' }],
  },
  'field-survey': {
    title: 'Field Election Survey Letter',
    description: 'Prepare constituency-assigned engagement letters for independent public opinion survey work.',
    create: 'New letter',
    fields: [amount('stipend', 'Salary / Stipend', 0)],
    columns: [{ key: 'reference', label: 'Reference' }, { key: 'position', label: 'Role' }, { key: 'area', label: 'Assigned area' },
      { key: 'stipend', label: 'Salary / Stipend' }, { key: 'date', label: 'Issue date' }],
  },
  experience: {
    title: 'Experience letters', description: 'Issue formal, signed Experience Certificates on A&H Solutions executive letterhead.',
    create: 'Draft experience letter',
    fields: [employees, { ...date, label: 'Issue date' }, { key: 'endDate', label: 'Relieving date', type: 'date' }, { ...notes, label: 'Conduct remarks' }],
    columns: [{ key: 'date', label: 'Issue date' }, { key: 'endDate', label: 'Relieving date' }],
  },
};

export const moduleStateLabels: Record<ModuleRecord['state'], string> = {
  draft: 'Draft', review: 'In review', approved: 'Approved', issuing: 'Issuance pending', issued: 'Issued',
  active: 'Active', inactive: 'Inactive', submitted: 'Awaiting review', accepted: 'Approved', correction: 'Correction pending',
};

export function initialField(field: Field, data?: Record<string, unknown>) {
  const value = data?.[field.key];
  if (value !== undefined) {
    if (field.type === 'money' || field.type === 'percent') return Number(value) / 100;
    if (field.key === 'presentHalfDays') return Number(value) / 2;
    return String(value);
  }
  if (field.initial !== undefined) return field.initial;
  if (field.type === 'date') return businessDate();
  if (field.type === 'month') return businessDate().slice(0, 7);
  return field.choices?.[0] ?? '';
}

export function recordValue(record: ModuleRecord, key: string) {
  const input = record.input as Record<string, unknown>;
  if (record.module === 'agreements') {
    const agreement = (record as ModuleRecord<'agreements'>).input;
    if (key === 'employeeCode') return agreement.particulars?.code ?? record.employee?.code ?? '—';
    if (key === 'position' && agreement.customDesignation) return `${agreement.customDesignation} · ${agreement.position}`;
  }
  if (record.module === 'field-survey' && key === 'stipend') {
    const { stipend, paymentBasis } = (record as ModuleRecord<'field-survey'>).input;
    return '₹' + formatMoney(stipend) + ' · ' + paymentBasis;
  }
  if (key === 'project') return record.projectTitle ?? '—';
  if (key === 'net') return record.payroll ? '₹' + formatMoney(record.payroll.net) : '—';
  if (key === 'achievement') return new Intl.NumberFormat('en-IN', { style: 'percent', maximumFractionDigits: 1 })
    .format(Number(input.completed) / Number(input.target));
  if (key === 'presentHalfDays') return String(Number(input[key]) / 2);
  if (key === 'achieved') return String(Number(input[key]) / 100) + '%';
  const field = moduleCatalog[record.module].fields.find(field => field.key === key);
  if (field?.type === 'money' && typeof input[key] === 'number') return '₹' + formatMoney(input[key]);
  if (key === 'employeeId') return record.employee?.name ?? record.title;
  if (key === 'projectId') return record.projectTitle ?? '—';
  return input[key] === undefined || input[key] === '' ? '—' : String(input[key]);
}
