import { canViewLeaveRequests } from '../shared/staffAccess';
import type { User } from 'firebase/auth';
import { deployedEmployeesPath, type DeployedEmployee } from '../shared/deployedEmployees';
import { leaveStatus, type LeaveRequest } from '../shared/employeeLeave';
import type { ProfileCorrection } from '../shared/employeePortal';
import { businessDate, compensationSummary, documentStatus, engagementPayLabels, offerEngagementUnit, type Employee, type Offer, type Staff } from '../shared/domain';
import { agreementParticulars, canReadModule, formatWorkedHours, governmentAgreementRole, jioFiberRetainerRole, type ModuleKey, type ModuleRecord } from '../shared/modules';
import { roleNames, type StaffAccount } from '../shared/staffAccess';
import { api } from './client';
import { csvText, fetchAll, fileDate, saveFile } from './csv';
import { deployedReportHeaders } from './deployedEmployeesReport';
import { moduleStateLabels } from './moduleCatalog';
import { buildZip } from './zip';
import { jioFiberOfferTitle } from './offerLetterNavigation';

export type Cell = string | number | null | undefined;
export type Table = { headers: string[]; rows: Cell[][] };

/** Every report a person can download. One CSV per page, in a clean format; the full report is all of them in one ZIP. */
export type ReportKey = ModuleKey | 'employees' | 'deployed-employees' | 'offers' | 'salary-offers' | 'government-agreements' | 'jiofiber-offer' | 'leave-requests'
  | 'profile-corrections' | 'staff-access' | 'document-wording' | 'activity-log';

// ---- Formatting: one style everywhere ------------------------------------------------------------------------------
const rupees = (paise: number | undefined) => paise === undefined ? '' : (paise / 100).toFixed(2);
const percent = (basisPoints: number | undefined) => basisPoints === undefined ? '' : (basisPoints / 100).toFixed(2);
/** Date and time as written in India: 2026-12-13 14:05. */
export function indiaTime(iso: string | undefined) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const part = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).reduce<Record<string, string>>((all, item) => ({ ...all, [item.type]: item.value }), {});
  return `${part.year}-${part.month}-${part.day} ${part.hour}:${part.minute}`;
}
const documentState = (record: { state: string; voidedAt?: string; supersededAt?: string; localReference?: true }) =>
  record.localReference ? 'Sample' : record.state === 'issued' ? documentStatus(record) : ({ draft: 'Draft', review: 'In review', approved: 'Approved', issuing: 'Issuing' } as Record<string, string>)[record.state] ?? record.state;
const state = (record: ModuleRecord) => moduleStateLabels[record.state] ?? record.state;
const employeeName = (record: ModuleRecord) => record.employee?.name ?? record.title;

// ---- The reports --------------------------------------------------------------------------------------------------
type Definition = { title: string; file: string; load: (user: User) => Promise<Table>; allowed: (staff: Staff, held: readonly string[]) => boolean; inFullReport?: false };
const modules = (user: User, key: ModuleKey, query = '') => fetchAll<ModuleRecord>(user, `/modules/${key}${query}`);
const people = (staff: Staff) => staff.role === 'admin' || staff.role === 'hr';
const employeePortalAdmin = (staff: Staff) => staff.role === 'admin' && staff.employeePortalEnabled === true;
const readable = (key: ModuleKey) => (staff: Staff, held: readonly string[]) => !held.includes(key) && canReadModule(key, staff.role, staff.uid);

const readableOffers = (staff: Staff, held: readonly string[]) => people(staff) && !held.includes('offers');
const offerReport = async (user: User, path: string): Promise<Table> => ({
  headers: ['Employee ID', 'Employee', 'Job title', 'Project', 'Manager', 'Pay model', 'Monthly fixed pay (INR)', 'Monthly incentive (INR)', 'Letter date', 'Status', 'Issued on', 'Version', 'Voided on', 'Void reason', 'Created on', 'Engagement amount (INR)', 'Rate basis'],
  rows: (await fetchAll<Offer>(user, path)).map(offer => {
    const pay = compensationSummary(offer.employee.compensation);
    return [offer.employee.code, offer.employee.name, offer.employee.title, offer.employee.project, offer.employee.manager,
      offer.engagement ? engagementPayLabels[offer.engagement.model] : offer.employee.compensation.model === 'target' ? 'Target-based' : 'On-roll',
      offer.engagement ? null : rupees(pay.monthlyFixed), offer.engagement ? null : rupees(pay.monthlyIncentive), offer.letterDate,
      documentState(offer), indiaTime(offer.issuedAt), offer.version ?? 1, indiaTime(offer.voidedAt), offer.voidReason, indiaTime(offer.createdAt), offer.engagement && rupees(offer.engagement.amount),
      offer.engagement && offerEngagementUnit(offer.engagement)];
  }),
});

const projectColumns = ['Code', 'Project', 'Client', 'Territory', 'Manager', 'Starts on', 'Ends on', 'Stage', 'Status', 'Notes', 'Created on'];
const projectRow = (record: ModuleRecord<'projects' | 'government'>, status: string) => ['code' in record.input ? record.input.code : '', record.title, record.input.client, record.input.territory, record.input.manager,
  record.input.startsOn, record.input.endsOn, record.input.stage, status, record.input.notes, indiaTime(record.createdAt)];

export const reports: Record<ReportKey, Definition> = {
  employees: {
    title: 'Employees', file: 'Employees', allowed: (staff, held) => people(staff) && !held.includes('employees'),
    load: async user => ({
      // The first 15 columns match the employee import template, so an exported file can be used for an import too.
      headers: ['Employee ID', 'Name', 'Job title', 'Department', 'Location', 'Manager', 'Project', 'Joining date', 'Status', 'Pay model',
        'Base salary per month (INR)', 'Housing per month (INR)', 'Other allowances per month (INR)', 'Incentive per month (INR)', 'Monthly target (activations)',
        'Phone', 'Email', 'Date of birth', 'Emergency contact'],
      rows: (await fetchAll<Employee>(user, '/employees')).map(employee => {
        const pay = employee.compensation;
        return [employee.code, employee.name, employee.title, employee.department, employee.location, employee.manager, employee.project, employee.joiningDate, employee.status,
          pay.model, rupees(pay.base), pay.model === 'fixed' ? rupees(pay.housing) : '', pay.model === 'fixed' ? rupees(pay.allowances) : '',
          pay.model === 'target' ? rupees(pay.incentive) : '', pay.model === 'target' ? pay.monthlyTarget : '',
          employee.phone, employee.email, employee.dateOfBirth, employee.emergencyContact];
      }),
    }),
  },
  'deployed-employees': {
    title: 'Deployed employees', file: 'Deployed-Employees',
    allowed: (staff, held) => staff.role === 'admin' && !held.includes('deployed-employees'),
    load: async user => ({
      headers: [...deployedReportHeaders],
      rows: (await fetchAll<DeployedEmployee>(user, deployedEmployeesPath)).map(record => [
        record.name, record.phone, record.joiningDate, record.department, record.location,
        record.compensationModel, rupees(record.salary),
      ]),
    }),
  },
  offers: {
    title: 'Offer letters', file: 'Offer-letters', allowed: readableOffers,
    load: user => offerReport(user, '/offers'),
  },
  'salary-offers': {
    title: 'Current offers', file: 'Offer-letters', allowed: readableOffers, inFullReport: false,
    load: user => offerReport(user, '/offers?view=current&kind=salary'),
  },
  projects: {
    title: 'Projects', file: 'Projects', allowed: readable('projects'),
    load: async user => {
      const [active, archived, employees] = await Promise.all([
        modules(user, 'projects'), modules(user, 'projects', '?states=inactive').catch(() => [] as ModuleRecord[]),
        // Only people who may see employees get the head-count column.
        fetchAll<Employee>(user, '/employees').catch(() => null),
      ]);
      const assigned = (record: ModuleRecord) => employees?.filter(employee => employee.projectId === record.id).length;
      const rows = [...(active as ModuleRecord<'projects'>[]).map(record => [record, 'Active'] as const), ...(archived as ModuleRecord<'projects'>[]).map(record => [record, 'Archived'] as const)]
        .map(([record, status]) => { const row = projectRow(record, status); return employees ? [...row.slice(0, 9), assigned(record), ...row.slice(9)] : row; });
      return { headers: employees ? [...projectColumns.slice(0, 9), 'Employees assigned', ...projectColumns.slice(9)] : projectColumns, rows };
    },
  },
  government: {
    title: 'Government projects', file: 'Government-projects', allowed: readable('government'),
    load: async user => ({
      // Government projects have no project code, so there is no Code column.
      headers: ['Project', 'Client', 'Territory', 'Manager', 'Starts on', 'Ends on', 'Stage', 'Status', 'Milestones', 'Notes', 'Created on'],
      rows: (await modules(user, 'government') as ModuleRecord<'government'>[]).map(record => [record.title, record.input.client, record.input.territory, record.input.manager,
        record.input.startsOn, record.input.endsOn, record.input.stage, state(record),
        (record.milestones ?? []).map(item => `${item.title} (due ${item.dueOn}, ${item.status})`).join(' | '), record.input.notes, indiaTime(record.createdAt)]),
    }),
  },
  agreements: {
    title: 'Agreements', file: 'Agreements', allowed: readable('agreements'),
    load: async user => agreementTable(await modules(user, 'agreements', '?' + new URLSearchParams({ excludePosition: jioFiberRetainerRole })) as ModuleRecord<'agreements'>[]),
  },
  'jiofiber-offer': {
    title: jioFiberOfferTitle, file: 'JioFiber-Telecalling-Offer-Letters', allowed: readable('agreements'),
    load: async user => agreementTable(await modules(user, 'agreements', '?' + new URLSearchParams({ position: jioFiberRetainerRole })) as ModuleRecord<'agreements'>[]),
  },
  'government-agreements': {
    title: 'Government project agreements', file: 'Government-project-agreements', inFullReport: false, allowed: readable('agreements'),
    load: async user => agreementTable(await modules(user, 'agreements', '?position=' + encodeURIComponent(governmentAgreementRole)) as ModuleRecord<'agreements'>[]),
  },
  payslips: {
    title: 'Payslips', file: 'Payslips', allowed: readable('payslips'),
    load: async user => ({
      headers: ['Employee ID', 'Employee', 'Pay period', 'Pay model', 'Working days', 'Days present', 'Achieved (%)', 'Gross (INR)', 'Target deduction (INR)', 'Attendance deduction (INR)',
        'Other deductions (INR)', 'Incentive (INR)', 'Net pay (INR)', 'Status', 'Issued on', 'Version', 'Deduction note'],
      rows: (await modules(user, 'payslips') as ModuleRecord<'payslips'>[]).map(record => [record.employee?.code ?? record.input.employeeId, employeeName(record), record.input.period,
        record.employee?.compensation.model === 'target' ? 'Target-based' : 'On-roll', record.input.workDays, record.input.presentHalfDays / 2,
        record.employee?.compensation.model === 'target' ? percent(record.input.achieved) : '',
        rupees(record.payroll?.gross), rupees(record.payroll?.targetLoss), rupees(record.payroll?.attendanceLoss), rupees(record.input.deductions), rupees(record.payroll?.incentive),
        rupees(record.payroll?.net), documentState(record), indiaTime(record.issuedAt), record.version ?? 1, record.input.notes]),
    }),
  },
  experience: {
    title: 'Experience letters', file: 'Experience-letters', allowed: readable('experience'),
    load: async user => ({
      headers: ['Employee ID', 'Employee', 'Job title', 'Joining date', 'Relieving date', 'Certificate date', 'Status', 'Issued on', 'Version'],
      rows: (await modules(user, 'experience') as ModuleRecord<'experience'>[]).map(record => [record.employee?.code ?? record.input.employeeId, employeeName(record), record.employee?.title,
        record.employee?.joiningDate, record.input.endDate, record.input.date, documentState(record), indiaTime(record.issuedAt), record.version ?? 1]),
    }),
  },
  'field-survey': {
    title: 'Field Election Survey Letters', file: 'Field-Election-Survey-Letters', allowed: readable('field-survey'),
    load: async user => surveyLetterTable(await fetchAll<ModuleRecord<'field-survey'>>(user, '/modules/field-survey'), false),
  },
  'political-survey-telecaller': {
    title: 'Political Survey Telecaller Letters', file: 'Political-Survey-Telecaller-Letters', allowed: readable('political-survey-telecaller'),
    load: async user => surveyLetterTable(await fetchAll<ModuleRecord<'political-survey-telecaller'>>(user, '/modules/political-survey-telecaller'), true),
  },
  credentials: {
    title: 'TL / ASM credentials', file: 'TL-ASM-credentials', allowed: readable('credentials'),
    load: async user => ({
      headers: ['Name', 'Role', 'Login email', 'Project', 'Territory', 'Status', 'Created on'],
      rows: (await modules(user, 'credentials') as ModuleRecord<'credentials'>[]).map(record => [record.title, record.input.position, record.input.email, record.projectTitle,
        record.territory, state(record), indiaTime(record.createdAt)]),
    }),
  },
  attendance: {
    title: 'Daily attendance', file: 'Daily-attendance', allowed: readable('attendance'),
    load: async user => ({
      headers: ['Date', 'Employee ID', 'Employee', 'Project', 'Manager', 'Attendance', 'Check-in', 'Check-out', 'Check-out date', 'Unpaid break (minutes)', 'Hours worked', 'Approval status', 'Notes', 'Work location'],
      rows: (await modules(user, 'attendance') as ModuleRecord<'attendance'>[]).map(record => [record.input.date, record.attendanceEmployee?.code ?? record.input.employeeId, record.title,
        record.projectTitle, record.attendanceEmployee?.manager, record.input.attendance, record.input.checkIn, record.input.checkOut, record.input.checkOutDate,
        record.input.unpaidBreakMinutes ?? 0, formatWorkedHours(record.input) === '—' ? '' : formatWorkedHours(record.input),
        record.attendanceClockOpen ? 'Checked in' : state(record), record.input.notes, record.input.workLocation]),
    }),
  },
  performance: {
    title: 'Performance tracking', file: 'Performance-tracking', allowed: readable('performance'),
    load: async user => ({
      headers: ['Period', 'Employee ID', 'Employee', 'Project', 'Target', 'Completed', 'Achievement (%)', 'Notes'],
      rows: (await modules(user, 'performance') as ModuleRecord<'performance'>[]).map(record => [record.input.period, record.input.employeeId, record.title, record.projectTitle,
        record.input.target, record.input.completed, record.input.target ? ((record.input.completed / record.input.target) * 100).toFixed(1) : '', record.input.notes]),
    }),
  },
  reports: {
    title: 'Jio Fiber & GPay reports', file: 'Jio-Fiber-and-GPay-reports', allowed: readable('reports'),
    load: async user => ({
      headers: ['Date', 'Project', 'Employee ID', 'Employee', 'Activity', 'Team role', 'Completed', 'Status', 'Notes'],
      rows: (await modules(user, 'reports') as ModuleRecord<'reports'>[]).map(record => [record.input.date, record.projectTitle, record.reportEmployeeCode ?? record.input.employeeId,
        record.input.employeeId ? record.title : '', record.input.activity, record.input.teamRole, record.input.completed, state(record), record.input.notes]),
    }),
  },
  'leave-requests': {
    title: 'Leave requests', file: 'Leave-requests', allowed: (staff, held) => canViewLeaveRequests(staff.role) && staff.employeePortalEnabled === true && !held.includes('leave-requests'),
    load: async user => {
      const today = businessDate();
      return {
        headers: ['Employee ID', 'Employee', 'Leave date', 'Leave type', 'Status', 'Reason', 'Decision note', 'Last updated'],
        rows: (await fetchAll<LeaveRequest>(user, '/leave-requests')).map(item => {
          const status = leaveStatus(item, today);
          return [item.employeeId, item.employeeName, item.date, item.type,
            status === 'rejected' ? 'Declined' : status === 'pending' ? 'Pending' : status === 'approved' ? 'Approved' : status,
            item.reason, item.decision, indiaTime(item.updatedAt)];
        }),
      };
    },
  },
  'profile-corrections': {
    title: 'Profile corrections', file: 'Profile-corrections', allowed: (staff, held) => employeePortalAdmin(staff) && !held.includes('profile-corrections'),
    load: async user => ({
      headers: ['Employee ID', 'Employee', 'Status', 'Requested correction', 'Requested on', 'Last updated'],
      rows: (await fetchAll<ProfileCorrection>(user, '/profile-corrections')).map(item => [
        item.employeeCode || item.employeeId, item.employeeName, item.state === 'pending' ? 'Pending review' : 'Reviewed',
        item.description, indiaTime(item.createdAt), indiaTime(item.updatedAt),
      ]),
    }),
  },
  'staff-access': {
    title: 'Staff access', file: 'Staff-access', allowed: staff => staff.role === 'admin',
    load: async user => ({
      headers: ['Name', 'Email', 'Role', 'Access', 'Assigned projects'],
      rows: (await fetchAll<StaffAccount>(user, '/staff-access')).map(account => [account.displayName, account.email, roleNames[account.role], account.active ? 'Active' : 'Revoked', account.projectIds.length]),
    }),
  },
  'document-wording': {
    title: 'Document wording history', file: 'Document-wording-history', allowed: (staff, held) => staff.role === 'admin' && !held.includes('templates'),
    load: async user => {
      const data = await api<{ history: { doc: string; version: number; publishedAt: string; publishedBy: string; note: string }[] }>(user, '/templates');
      return { headers: ['Document', 'Version', 'Published on', 'Published by', 'What changed'],
        rows: data.history.map(item => [item.doc === 'offer' ? 'Offer letter' : item.doc === 'agreement' ? 'Agreement' : 'Experience letter', item.version, indiaTime(item.publishedAt), item.publishedBy, item.note]) };
    },
  },
  'activity-log': {
    title: 'Activity log', file: 'Activity-log', allowed: (staff, held) => staff.role === 'admin' && !held.includes('audit'),
    load: async user => ({
      headers: ['When', 'Who', 'Action', 'Record', 'Details'],
      rows: (await fetchAll<{ actor: string; action: string; recordId: string; at: string; detail?: string }>(user, '/system/audit'))
        .map(entry => [indiaTime(entry.at), entry.actor, entry.action.replace(/[-:_]+/g, ' '), entry.recordId, entry.detail]),
    }),
  },
};

function surveyLetterTable(records: ModuleRecord<'field-survey' | 'political-survey-telecaller'>[], telecaller: boolean): Table {
  return {
    headers: ['Employee ID', 'Employee', 'Reference', 'Designation', 'Contact number', 'Email', 'Residential address',
      'Letter date', 'Project start date', ...(telecaller ? ['Fixed monthly salary (INR)']
        : ['Joining date', 'Assigned survey area', 'Salary / stipend (INR)', 'Payment basis']),
      'Status', 'Issued on', 'Version', 'Voided on'],
    rows: records.map(record => {
      const input = record.input;
      return [record.employee?.code ?? input.employeeCode ?? input.employeeId, input.title, input.reference, input.position, input.phone, input.email, input.address,
        input.date, input.startDate, ...('area' in input
          ? [input.joiningDate, input.area, rupees(input.stipend), input.paymentBasis] : [rupees(input.stipend)]),
        documentState(record), indiaTime(record.issuedAt), record.version ?? 1, indiaTime(record.voidedAt)];
    }),
  };
}

function agreementTable(records: ModuleRecord<'agreements'>[]): Table {
  return {
    headers: ['Employee ID', 'Employee', 'Joining date', 'Phone', 'Date of birth', 'Blood group', 'Address', 'Designation', 'Project', 'Agreement date', 'Monthly base (INR)',
      'Profit share (%)', 'Fallback (INR)', 'Baseline (INR)', 'Multiplier', 'Status', 'Issued on', 'Version', 'Voided on',
      'Agreement reference', 'Monthly activation target', 'Compensation notes'],
    rows: records.map(record => {
      const person = record.input.particulars ?? agreementParticulars(record.employee);
      return [person.code || record.input.employeeId, person.name || record.title, person.joiningDate, person.phone, person.dateOfBirth, person.bloodGroup, person.address,
        record.input.customDesignation ? `${record.input.customDesignation} (${record.input.position})` : record.input.position, record.projectTitle, record.input.date,
        rupees(record.input.monthlyBase), record.input.profitShare, rupees(record.input.fallback), rupees(record.input.baseline), record.input.multiplier,
        documentState(record), indiaTime(record.issuedAt), record.version ?? 1, indiaTime(record.voidedAt),
        record.input.agreementReference, record.input.monthlyActivationTarget, record.input.payoutNotes];
    }),
  };
}

// ---- Downloading --------------------------------------------------------------------------------------------------
/** Tells the Activity log who took a report (best effort: a failure here never blocks the download). */
async function logExport(user: User, report: string, rows: number, files?: number) {
  try { await api(user, '/export-log', { report, rows, ...(files ? { files } : {}) }); } catch { /* the file is already saved */ }
}

/** One page's report as a CSV file. */
export async function downloadReport(user: User, key: ReportKey) {
  const report = reports[key];
  const table = await report.load(user);
  saveFile(`AH-${report.file}-${fileDate()}.csv`, new Blob([csvText([table.headers, ...table.rows])], { type: 'text/csv;charset=utf-8' }));
  await logExport(user, key, table.rows.length);
  return table.rows.length;
}

export const fullReportKeys = (staff: Staff, held: readonly string[]) =>
  (Object.keys(reports) as ReportKey[]).filter(key => reports[key].inFullReport !== false && reports[key].allowed(staff, held));

export const readmeText = (staff: Staff, generatedAt: Date, files: { name: string; title: string; rows: number }[]) => [
  'A&H Solutions: HR & Operations report',
  '======================================',
  '',
  `Prepared on:  ${indiaTime(generatedAt.toISOString())} (India time)`,
  `Prepared by:  ${staff.displayName} (${roleNames[staff.role]})`,
  '',
  'Files in this report (one per page of the portal):',
  ...files.map(file => `  ${file.name.padEnd(42)} ${String(file.rows).padStart(7)} rows   ${file.title}`),
  '',
  'About these files',
  '  - Each file is a CSV (comma-separated) table with a header row. Open it in Excel, Google Sheets or any spreadsheet program.',
  '  - Dates are YYYY-MM-DD. Times are India time (YYYY-MM-DD HH:MM). Amounts are in rupees (INR) with two decimals.',
  '  - A report is a snapshot of the portal at the time it was prepared.',
  '',
  'Confidential',
  '  This report contains personal and payroll information. Store it somewhere private, share it only with people who are allowed to',
  '  see it, and delete copies you no longer need. The portal records who prepared each report in its Activity log.',
  '',
].join('\r\n');

/** Every report the person can see, as one ZIP with a CSV per page and a README. Reports progress as it goes. */
export async function downloadFullReport(user: User, staff: Staff, held: readonly string[], onProgress: (done: number, total: number, title: string) => void) {
  const keys = fullReportKeys(staff, held);
  const encoder = new TextEncoder();
  const files: { name: string; data: Uint8Array }[] = [];
  const summary: { name: string; title: string; rows: number }[] = [];
  let total = 0;
  for (const [index, key] of keys.entries()) {
    const report = reports[key];
    onProgress(index, keys.length, report.title);
    const table = await report.load(user);
    const name = `${String(index + 1).padStart(2, '0')}-${report.file}.csv`;
    files.push({ name, data: encoder.encode(csvText([table.headers, ...table.rows])) });
    summary.push({ name, title: report.title, rows: table.rows.length });
    total += table.rows.length;
  }
  const generatedAt = new Date();
  files.unshift({ name: '00-README.txt', data: encoder.encode(readmeText(staff, generatedAt, summary)) });
  onProgress(keys.length, keys.length, 'Packing the files');
  saveFile(`AH-Full-Report-${fileDate()}.zip`, new Blob([buildZip(files, generatedAt) as BlobPart], { type: 'application/zip' }));
  await logExport(user, 'full-report', total, keys.length);
  return { files: keys.length, rows: total };
}
