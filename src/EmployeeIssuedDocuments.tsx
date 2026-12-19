import { jioFiberOfferTitle } from './offerLetterNavigation';
import { Eye, FileText, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { compensationSummary, documentStatus, engagementPayLabels, formatMoney, offerEngagementLabels, offerEngagementUnit, type Offer } from '../shared/domain';
import type { FieldSurveyInput, TelecallerInput } from '../shared/fieldSurvey';
import { agreementParticulars, jioFiberRetainerRole, type ModuleRecord } from '../shared/modules';
import { AgreementCompensation } from './AgreementRegistryRow';
import { moduleCatalog } from './moduleCatalog';

type Detail = readonly [label: string, value: ReactNode];
const dayFormat = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const monthFormat = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const day = (value?: string) => value ? dayFormat.format(new Date(value)) : undefined;
const money = (value?: number) => value === undefined ? undefined : '₹' + formatMoney(value);

function surveyDetails(input: FieldSurveyInput | TelecallerInput, employeeCode?: string): Detail[] {
  return [
    ['Reference number', input.reference],
    ['Employee ID', input.employeeCode ?? employeeCode],
    ['Full name', input.title],
    ['Role / designation', input.position],
    ['Letter issue date', day(input.date)],
    ...('joiningDate' in input ? [['Date of joining', day(input.joiningDate)], ['Constituency / survey area', input.area]] as const : []),
    ['Project start date', day(input.startDate)],
    ...('paymentBasis' in input
      ? [['Salary / stipend', money(input.stipend)], ['Payment basis', input.paymentBasis]] as const
      : [['Fixed monthly salary', money(input.stipend)]] as const),
    ['Contact number', input.phone],
    ['Email', input.email],
    ['Residential address', input.address],
  ];
}

function documentDetails(record: ModuleRecord): Detail[] {
  switch (record.module) {
    case 'field-survey':
    case 'political-survey-telecaller':
      return surveyDetails(record.input as FieldSurveyInput | TelecallerInput, record.employee?.code);
    case 'agreements': {
      const { input, employee, projectTitle } = record as ModuleRecord<'agreements'>;
      const person = input.particulars ?? agreementParticulars(employee);
      return [
        ['Reference number', input.agreementReference], ['Full name', person.name],
        ['Role / designation', input.customDesignation || person.designation || input.position],
        ['Project', projectTitle || employee?.project], ['Department', person.department],
        ['Letter issue date', day(input.date)], ['Date of joining', day(person.joiningDate)],
        ['Compensation', <AgreementCompensation input={input}/>],
        ['Contact number', person.phone], ['Email', person.email], ['Residential address', person.address],
      ];
    }
    case 'experience': {
      const { input, employee } = record as ModuleRecord<'experience'>;
      return [
        ['Reference number', employee?.code && 'AH/EXP/' + employee.code],
        ['Role / designation', employee?.title], ['Department', employee?.department],
        ['Date of joining', day(employee?.joiningDate)], ['Last working date', day(input.endDate)],
        ['Letter issue date', day(input.date)],
      ];
    }
    case 'payslips': {
      const { input, payroll, employee } = record as ModuleRecord<'payslips'>;
      return [
        ['Reference number', 'AH / ' + record.id.slice(0, 12).toUpperCase()],
        ['Pay period', monthFormat.format(new Date(input.period + '-01T00:00:00Z'))],
        ['Compensation model', employee?.compensation.model === 'target' ? 'Target-Based' : 'On-Roll'],
        ['Net pay', money(payroll?.net)], ['Issued on', day(record.issuedAt)],
      ];
    }
    default:
      return [['Issued on', day(record.issuedAt)]];
  }
}

function offerDetails(offer: Offer): Detail[] {
  const { employee } = offer;
  const pay = compensationSummary(employee.compensation);
  return [
    ['Reference number', `AH / ${employee.code} / ${offer.id.slice(0, 8).toUpperCase()}`],
    ['Role / designation', employee.title], ['Department', employee.department],
    ['Project', employee.project], ['Reporting manager', employee.manager],
    ['Letter issue date', day(offer.letterDate)], ['Date of joining', day(employee.joiningDate)],
    ...(offer.engagement ? [
      ['Compensation model', engagementPayLabels[offer.engagement.model]],
      ['Compensation', `${money(offer.engagement.amount)} ${offerEngagementUnit(offer.engagement)}`],
      ['Engagement end date', day(offer.engagement.endDate)],
    ] as Detail[] : [
      ['Compensation model', employee.compensation.model === 'target' ? 'Target-Based' : 'On-Roll'],
      [employee.compensation.model === 'target' ? 'Monthly pay at target' : 'Monthly gross pay', money(pay.monthlyTotal)],
    ] as Detail[]),
  ];
}

function documentTitle(record: ModuleRecord) {
  switch (record.module) {
    case 'agreements':
      return (record.input as ModuleRecord<'agreements'>['input']).position === jioFiberRetainerRole
        ? jioFiberOfferTitle : 'Agreement';
    case 'payslips': return 'Payslip';
    case 'experience': return 'Experience Letter';
    default: return moduleCatalog[record.module].title;
  }
}

export type EmployeeDocumentArchive = { items: Offer[]; documents: ModuleRecord[] };

type DocumentActions = {
  onOpenOffer: (offer: Offer) => void;
  onOpenDocument: (record: ModuleRecord) => void;
};

export function employeeDocumentEntries(archive: EmployeeDocumentArchive, { onOpenOffer, onOpenDocument }: DocumentActions) {
  return [
    ...archive.items.map(record => ({ record, type: 'offers', title: record.engagement ? offerEngagementLabels[record.engagement.model].title : 'Offer Letter', open: () => onOpenOffer(record) })),
    ...archive.documents.map(record => ({ record, type: record.module, title: documentTitle(record), open: () => onOpenDocument(record) })),
  ].sort((a, b) => (b.record.issuedAt ?? b.record.updatedAt).localeCompare(a.record.issuedAt ?? a.record.updatedAt));
}

type DocumentEntry = ReturnType<typeof employeeDocumentEntries>[number];

function statusLabel(record: DocumentEntry['record']) {
  return documentStatus(record) + ((record.version ?? 1) > 1 ? ' · v' + record.version : '');
}

export function EmployeeDocumentChooser({ name, documents, onClose }: {
  name: string;
  documents: DocumentEntry[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="employee-document-chooser" aria-labelledby="employee-document-chooser-title"
    onClose={onClose}>
    <header className="employee-document-chooser-header">
      <div>
        <h2 id="employee-document-chooser-title">{documents.length ? 'Choose a document' : 'Issued documents'}</h2>
        <p>{name}</p>
      </div>
      <form method="dialog">
        <button className="icon-button employee-document-chooser-close" aria-label="Close" title="Close">
          <X size={16} aria-hidden="true"/>
        </button>
      </form>
    </header>
    {documents.length ? <ul>{documents.map(({ record, type, title, open }) =>
      <li key={type + ':' + record.id}>
        <button type="button" className="button employee-issued-open" data-document-type={type} onClick={() => {
          ref.current?.close();
          open();
        }}>
          <span>
            {title}
            <small>{[statusLabel(record), day(record.issuedAt ?? record.updatedAt), record.id.slice(0, 8).toUpperCase()].filter(Boolean).join(' · ')}</small>
          </span>
          <Eye size={16} aria-hidden="true"/>
        </button>
      </li>)}</ul> : <div className="employee-document-chooser-empty">
        <FileText size={18} aria-hidden="true"/>
        <p>No documents have been issued for this employee.</p>
      </div>}
  </dialog>;
}

export function EmployeeIssuedDocuments({ archive, ...actions }: DocumentActions & { archive: EmployeeDocumentArchive }) {
  const documents = employeeDocumentEntries(archive, actions);

  if (!documents.length) return <p>No documents have been issued for this employee.</p>;
  return <ul className="employee-issued-documents">{documents.map(({ record, type, title, open }) => {
    const details = 'module' in record ? documentDetails(record) : offerDetails(record);
    const status = documentStatus(record);
    return <li className="employee-issued-document" key={type + ':' + record.id} data-issued-id={record.id} data-document-type={type}>
      <header>
        <h3>{title}</h3>
        <span className={status === 'Issued' ? 'status issued' : 'status'}>{statusLabel(record)}</span>
      </header>
      <dl className="employee-issued-details">
        {details.filter(([, value]) => value !== '' && value != null).map(([label, value]) =>
          <div key={label} className={label === 'Residential address' ? 'employee-issued-address' : undefined}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <button type="button" className="button employee-issued-open" onClick={open}>{title}</button>
    </li>;
  })}</ul>;
}
