import { Download, Pencil, Trash2 } from 'lucide-react';
import { formatMoney, documentStatus } from '../shared/domain';
import { agreementParticulars, jioFiberRetainerRole, jioFiberRetainerDesignation, type ModuleRecord } from '../shared/modules';
import { resolveAgreementMultiplierMetrics, resolveFixedSalaryBreakdown, resolveHRPayoutBreakdown } from '../documents/agreementTerms';
import { moduleStateLabels } from './moduleCatalog';
import { PdfPreviewButton } from './PdfPreviewButton';

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dateLabel = (date: string) => date ? dateFormat.format(new Date(date + 'T00:00:00Z')) : '—';
const money = (paise: number) => '₹' + formatMoney(paise);

export function AgreementCompensation({ input }: { input: ModuleRecord<'agreements'>['input'] }) {
  if (input.position === jioFiberRetainerRole) {
    return <><strong>{money(input.monthlyBase)}/mo at target</strong>
      <small>{input.monthlyActivationTarget?.toLocaleString('en-IN')} verified activations · WFH</small></>;
  }
  if (input.position === 'Full Stack Web Developer') {
    const fixed = resolveFixedSalaryBreakdown({
      salaryAmount: input.monthlyBase / 100, basicSalary: input.basicSalary === undefined ? undefined : input.basicSalary / 100,
      hraAmount: input.hraAmount === undefined ? undefined : input.hraAmount / 100,
      specialAllowance: input.specialAllowance === undefined ? undefined : input.specialAllowance / 100,
      pfApplicable: input.pfTreatment === 'applicable',
    });
    return <><strong>Fixed {money(fixed.totalMonthlySalary * 100)}/mo</strong>
      <small>Basic {money(fixed.basicSalary * 100)} · HRA {money(fixed.hraAmount * 100)} · Special {money(fixed.specialAllowance * 100)}</small>
      <small>PF {fixed.pfApplicable ? 'applicable' : 'not applicable'}</small></>;
  }
  if (input.position === 'HR / Talent Acquisition') {
    const payout = resolveHRPayoutBreakdown({
      hrProjectScope: input.recruitmentScope, hrPrivatePayoutRate: input.privateRate / 100, hrGovPayoutRate: input.governmentRate / 100,
    });
    return <><strong>{[payout.includesPrivate && 'Pvt ' + money(payout.privateRate * 100),
      payout.includesGovernment && 'Gov ' + money(payout.govRate * 100)].filter(Boolean).join(' · ')}</strong>
      <small>Per eligible candidate · 45-day rule</small></>;
  }
  if (input.position === 'Operation Head (Government Projects)') {
    return <><strong>Retainer {money(input.monthlyBase)}/mo</strong><small>35% profit share</small></>;
  }
  const metrics = resolveAgreementMultiplierMetrics({
    agreementRole: input.position, baselineGrossProfit: input.baseline / 100, targetMultiplier: input.multiplier,
    salaryAmount: input.monthlyBase / 100, fallbackSalaryAmount: input.fallback / 100,
    achievedPerformance: input.achievedPerformance === undefined ? undefined : input.achievedPerformance / 100,
    profitSharePercent: input.profitShare, fallbackProfitPercent: input.fallbackProfitPercent,
  });
  const range = <small>1× {money(metrics.baselineGrossProfit * 100)} → {metrics.multiplierLabel} {money(metrics.targetGrossProfit * 100)}</small>;
  if (metrics.mode === 'profit-share') return <><strong>No fixed salary</strong>{range}
    <small>Up to {metrics.targetProfitSharePercent}% · {metrics.fallbackProfitPercent}% fallback</small></>;
  return <><strong>{money(input.monthlyBase)} at {metrics.multiplierLabel}</strong>{range}
    <small>Fallback {money(input.fallback)}{input.profitShare > 0 ? ' · ' + input.profitShare + '% share' : ''}</small></>;
}

export function AgreementRegistryRow({ record, busy, demo = false, onView, onPreview, onEdit, onDownload, onDelete, onDiscard }: {
  record: ModuleRecord<'agreements'>; busy: boolean; demo?: boolean;
  onView: () => void; onPreview: () => void; onEdit?: () => void; onDownload: () => void; onDelete?: () => void; onDiscard?: () => void;
}) {
  const input = record.input;
  const documentLabel = input.position === jioFiberRetainerRole ? 'offer letter' : 'agreement';
  const employee = input.particulars ?? agreementParticulars(record.employee);
  const designation = input.customDesignation || (input.position === 'Full Stack Web Developer'
    ? [employee.designation, employee.department].filter(Boolean).join(' · ') : input.position === jioFiberRetainerRole ? jioFiberRetainerDesignation : '');
  const contactDetails = [employee.code, employee.phone,
    employee.dateOfBirth && 'DOB ' + dateLabel(employee.dateOfBirth),
    employee.bloodGroup && 'Blood group ' + employee.bloodGroup].filter(Boolean).join(' · ');

  return <tr data-record-id={record.id}>
    <td data-label="Employee & address"><div>
      <strong>{record.title}</strong>
      {contactDetails && <small>{contactDetails}</small>}
      {input.agreementReference && <small>{input.agreementReference}</small>}
      {employee.address && <small className="agreement-registry-address" title={employee.address}>{employee.address}</small>}
    </div></td>
    <td data-label="Project & role"><div><strong>{input.position}</strong>
      {designation && <small>{designation}</small>}
      <small>{record.projectTitle ?? record.employee?.project ?? '—'}</small>
    </div></td>
    <td data-label="Salary & share"><div><AgreementCompensation input={input}/></div></td>
    <td data-label="Dates"><div className="agreement-dates">
      <small>Join {dateLabel(employee.joiningDate)}</small><small>Issue {dateLabel(input.date)}</small>
    </div></td>
    <td className="agreement-date-status" data-label="Status">
      <span className={'status ' + record.state}>{demo ? 'Sample' : record.state === 'issued' ? documentStatus(record) : moduleStateLabels[record.state]}</span></td>
    <td data-label="Actions"><div className="agreement-registry-action">
      <div className="actions">
        <button type="button" className="button" onClick={onView} disabled={busy}>View</button>
        <PdfPreviewButton documentName={record.title} onClick={onPreview} disabled={busy}/>
        {onEdit && <button type="button" className="icon-button" title={'Edit ' + documentLabel} aria-label={'Edit ' + documentLabel + ' for ' + record.title} onClick={onEdit} disabled={busy}><Pencil size={15} aria-hidden="true"/></button>}
        {onDiscard && <button type="button" className="button" aria-label={'Discard draft ' + documentLabel + ' for ' + record.title} onClick={onDiscard} disabled={busy}><Trash2 size={16} aria-hidden="true"/> Discard</button>}
        {onDelete && <button type="button" className="icon-button delete-action" title={'Delete ' + documentLabel} aria-label={'Delete ' + documentLabel + ' for ' + record.title} onClick={onDelete} disabled={busy}><Trash2 size={17} aria-hidden="true"/></button>}
        <button type="button" className="icon-button agreement-download" aria-label={'Download ' + documentLabel + ' for ' + record.title} title="Download PDF" onClick={onDownload} disabled={busy}><Download size={17}/></button>
      </div>
    </div></td>
  </tr>;
}
