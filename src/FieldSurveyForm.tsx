import { ScrollablePdfPreview, type PdfPreviewSource } from './ScrollablePdfPreview';
import { Download, FileText, Printer } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { businessDate } from '../shared/domain';
import { assignedSurveyLocationLabel, defaultSurveyEngagementType, fieldFacilityChoices, fieldSurveyMonthlySalary, fieldSurveySchema, pendingSurveyReference, surveyPaymentBases, surveyRoles, surveyValidity, telecallerMonthlySalary, telecallerRole, telecallerSchema, type SurveyLetterModule, type TelecallerInput, type FieldSurveyInput } from '../shared/fieldSurvey';
import type { ModuleRecord } from '../shared/modules';
import type { AgreementEmployee } from './AgreementForm';
import type { ModuleOptions } from './ModuleForm';
import { buildPdf } from './pdfClient';
import { PortalSelect } from './PortalSelect';

type FormFields = Omit<FieldSurveyInput, 'stipend'> & { stipend: string }
  & Pick<TelecallerInput, 'assignedLocation' | 'guardianName' | 'dateOfBirth' | 'residentialLocality' | 'projectStartDate'>;

export function FieldSurveyForm({ module, existing, options, busy, loadEmployee, loadReference, checkReference, checkEmployeeCode, onSave, onCancel }: {
  module: SurveyLetterModule; existing?: ModuleRecord<SurveyLetterModule>; options: ModuleOptions; busy: boolean;
  loadReference: (year?: string) => Promise<{ reference?: string; employeeCode: string }>;
  checkReference: (reference: string, exclude?: string, source?: string) => Promise<{ occupied: boolean }>;
  checkEmployeeCode: (code: string) => Promise<{ occupied: boolean }>;
  loadEmployee: (id: string) => Promise<AgreementEmployee>;
  onSave: (fields: FieldSurveyInput | TelecallerInput) => void; onCancel: () => void;
}) {
  const telecaller = module === 'political-survey-telecaller';
  const schema = telecaller ? telecallerSchema : fieldSurveySchema;
  const [fields, setFields] = useState<FormFields>(() => {
    const date = businessDate();
    const engagementType = existing?.input.engagementType || defaultSurveyEngagementType(module);
    if (existing) return { joiningDate: date, area: '', paymentBasis: surveyPaymentBases[0],
      ...existing.input, engagementType, employeeCode: existing.employee?.code ?? existing.input.employeeCode, stipend: String(existing.input.stipend / 100) };
    return { title: '', phone: '', email: '', address: '', area: '', date, joiningDate: date, startDate: date, engagementType,
      position: telecaller ? telecallerRole : surveyRoles[0], reference: pendingSurveyReference,
      stipend: String(telecaller ? telecallerMonthlySalary : fieldSurveyMonthlySalary), paymentBasis: 'Monthly Salary' };
  });
  const [loadingEmployee, setLoadingEmployee] = useState(false);
  const [formError, setFormError] = useState('');
  const [referenceResult, setReferenceResult] = useState<{ year: string; reference?: string; employeeCode?: string; failed?: boolean }>();
  const [codeCheck, setCodeCheck] = useState<{ code: string; occupied: boolean }>();
  const linked = Boolean(fields.employeeId || existing?.employee);
  const employeeCode = fields.employeeCode ?? (linked ? undefined : referenceResult?.employeeCode);
  const manualCode = employeeCode?.trim().toUpperCase();
  const codeToCheck = !linked && manualCode && /^[A-Z0-9][A-Z0-9_-]{0,79}$/.test(manualCode) ? manualCode : '';
  const checkingCode = Boolean(codeToCheck && codeToCheck !== codeCheck?.code);
  const codeOccupied = Boolean(codeToCheck && codeToCheck === codeCheck?.code && codeCheck.occupied);
  const [referenceOverride, setReferenceOverride] = useState<string>();
  const [referenceCheck, setReferenceCheck] = useState<{ value: string; occupied: boolean }>();
  const canEditReference = !existing || existing.state === 'draft' || existing.state === 'issued';
  const parsedOverride = fieldSurveySchema.shape.reference.safeParse(referenceOverride);
  const referenceToCheck = canEditReference && parsedOverride.success && parsedOverride.data !== existing?.input.reference
    ? parsedOverride.data : undefined;
  const checkingReference = Boolean(referenceToCheck && referenceToCheck !== referenceCheck?.value);
  const referenceOccupied = Boolean(referenceToCheck && referenceToCheck === referenceCheck?.value && referenceCheck.occupied);
  const invalidReference = Boolean(referenceOverride && !parsedOverride.success);
  const year = fields.date.slice(0, 4);
  const suggestedReference = existing ? fields.reference : referenceResult?.year === year ? referenceResult.reference : undefined;
  const reference = referenceOverride ?? suggestedReference;
  const draftReference = parsedOverride.success ? parsedOverride.data : fields.reference;
  const referenceFailed = !existing && referenceResult?.year === year && referenceResult.failed;

  useEffect(() => {
    if ((!existing && !/^[0-9]{4}$/.test(year)) || (existing && (existing.employee || existing.input.employeeId))) return;
    let active = true;
    void loadReference(existing ? undefined : year)
      .then(({ reference, employeeCode }) => { if (active) setReferenceResult({ year, reference, employeeCode }); })
      .catch(() => { if (active) setReferenceResult({ year, failed: true }); });
    return () => { active = false; };
  }, [existing, loadReference, year]);

  useEffect(() => {
    if (!referenceToCheck) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkReference(referenceToCheck, existing?.id, existing?.replacesId)
        .then(({ occupied }) => { if (active) setReferenceCheck({ value: referenceToCheck, occupied }); })
        .catch(() => { if (active) setReferenceCheck({ value: referenceToCheck, occupied: false }); });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [referenceToCheck, checkReference, existing?.id, existing?.replacesId]);

  useEffect(() => {
    if (!codeToCheck) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkEmployeeCode(codeToCheck)
        .then(({ occupied }) => { if (active) setCodeCheck({ code: codeToCheck, occupied }); })
        .catch(() => { if (active) setCodeCheck({ code: codeToCheck, occupied: false }); });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [codeToCheck, checkEmployeeCode]);
  const [preview, setPreview] = useState<{ fields: FormFields; reference?: string; pdf?: PdfPreviewSource; error?: string }>();
  const result = schema.safeParse({ ...fields, assignedLocation: fields.assignedLocation?.trim() || undefined, reference: draftReference, employeeCode: manualCode || undefined, stipend: Math.round(Number(fields.stipend) * 100) });
  const valid = result.success;
  const pdf = preview?.fields === fields && preview.reference === reference ? preview.pdf : undefined;
  const previewUrl = pdf?.url;
  const previewError = preview?.fields === fields && preview.reference === reference ? preview.error : undefined;

  useEffect(() => {
    const parsed = schema.safeParse({ ...fields, assignedLocation: fields.assignedLocation?.trim() || undefined, reference: draftReference, employeeCode: manualCode || undefined, stipend: Math.round(Number(fields.stipend) * 100) });
    if (!parsed.success || (!reference && !referenceFailed)) return;
    const now = new Date().toISOString();
    const record: ModuleRecord<SurveyLetterModule> = {
      id: existing?.id ?? 'preview', input: { ...parsed.data, reference: reference ?? parsed.data.reference }, title: parsed.data.title, module, state: 'draft',
      createdBy: '', createdAt: existing?.createdAt ?? now, updatedAt: now, template: module + '-v2',
    };
    let active = true;
    let url: string | undefined;
    const timeout = window.setTimeout(async () => {
      try {
        const bytes = await buildPdf({ kind: 'module', record }, true);
        if (active) {
          const blob = new Blob([bytes], { type: 'application/pdf' });
          url = URL.createObjectURL(blob);
          setPreview({ fields, reference, pdf: { url, blob } });
        }
      } catch (error) {
        if (active) setPreview({ fields, reference, error: (error as Error).message });
      }
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      if (url) URL.revokeObjectURL(url);
    };
  }, [fields, draftReference, existing?.id, existing?.createdAt, manualCode, module, reference, referenceFailed, schema]);

  function change<K extends keyof FormFields>(key: K, value: FormFields[K]) {
    setFormError('');
    setFields(previous => ({ ...previous, [key]: value }));
  }

  async function autofill(id: string) {
    if (!id) {
      setFields(previous => ({ ...previous, employeeId: undefined, employeeCode: undefined }));
      return;
    }
    setLoadingEmployee(true);
    setFormError('');
    try {
      const { particulars } = await loadEmployee(id);
      setFields(previous => ({ ...previous, employeeId: id, employeeCode: particulars.code, title: particulars.name, phone: particulars.phone,
        email: particulars.email, address: particulars.address, joiningDate: particulars.joiningDate || previous.joiningDate,
        guardianName: undefined, dateOfBirth: particulars.dateOfBirth || undefined, residentialLocality: undefined,
        alternatePhone: undefined, residentialCity: undefined, residentialState: undefined, residentialPin: undefined,
      }));
    } catch (error) {
      setFormError((error as Error).message);
    } finally {
      setLoadingEmployee(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (result.success && previewUrl && !codeOccupied && !checkingCode && !referenceOccupied && !checkingReference && !invalidReference) onSave(result.data);
    else if (!result.success) setFormError('Check the required details and enter a positive amount.');
  }

  function field(key: Exclude<keyof FormFields, 'employeeId' | 'paymentBasis'>, label: string, options: {
    type?: string; required?: boolean; maxLength?: number; placeholder?: string;
  } = {}) {
    const { type = 'text', required = true, maxLength, placeholder } = options;
    return <label>{label}<input type={type} required={required} maxLength={maxLength} placeholder={placeholder}
      value={fields[key] ?? ''} min={key === 'stipend' ? '0.01' : undefined} max={key === 'stipend' ? '1000000' : undefined}
      step={key === 'stipend' ? '0.01' : undefined} onChange={event => change(key, event.currentTarget.value)}/></label>;
  }

  return <div className="survey-letter-editor">
    <form className="record-form agreement-form survey-letter-form" onSubmit={submit}>
      <h2>{existing ? 'Edit' : 'New'} {telecaller ? 'telecaller letter' : 'engagement letter'}</h2>
      <fieldset className="survey-letter-fields" disabled={busy || loadingEmployee}>
        {(!existing || (existing.state === 'draft' && !existing.replacesId && !existing.input.employeeId)) && <div className="portal-select-field survey-autofill agreement-wide"><span>Quick-fill from existing employee <small>(optional)</small></span>
          <PortalSelect label="Quick-fill from existing employee" value={fields.employeeId ?? ''} onChange={id => void autofill(id)}>
            <option value="">Enter details manually</option>
            {options.employees.map(employee => <option key={employee.id} value={employee.id}>{employee.label}</option>)}
          </PortalSelect>
        </div>}
        <div className="portal-select-field">
          <label htmlFor="survey-reference-number">Reference number</label>
          <input id="survey-reference-number" readOnly={!canEditReference} maxLength={48} value={reference ?? ''}
            placeholder={referenceFailed ? 'Enter a reference or save to generate one' : 'Loading next reference…'}
            aria-invalid={referenceOccupied || invalidReference || undefined}
            aria-describedby={referenceOccupied || invalidReference ? 'survey-reference-hint' : undefined}
            onChange={event => setReferenceOverride(event.currentTarget.value)}
            onBlur={() => { if (referenceOverride === '') setReferenceOverride(undefined); }}/>
          {referenceOccupied && <small id="survey-reference-hint" className="survey-code-error" role="alert">This reference number is already in use. Enter a different number.</small>}
          {invalidReference && <small id="survey-reference-hint" className="survey-code-error" role="alert">Use letters, numbers, slashes, periods, underscores or hyphens, starting with a letter or number.</small>}
        </div>
        {field('date', 'Issue date', { type: 'date' })}
        {field('title', 'Full name', { maxLength: 100, placeholder: 'e.g. Amina Dar' })}
        <div className="portal-select-field">
          <label htmlFor="survey-employee-code">Employee ID</label>
          <input id="survey-employee-code" maxLength={80} pattern={'[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,79}'}
            placeholder="e.g. AH-EMP-001" readOnly={linked}
            aria-invalid={codeOccupied || undefined}
            aria-describedby={codeOccupied || !linked ? 'survey-employee-code-hint' : undefined}
            value={employeeCode ?? ''}
            onChange={event => change('employeeCode', event.currentTarget.value)}
            onBlur={() => { if (!linked && fields.employeeCode === '') change('employeeCode', undefined); }}/>
          {codeOccupied
            ? <small id="survey-employee-code-hint" className="survey-code-error" role="alert">This Employee ID is already in use. Enter a different ID or select the existing employee.</small>
            : !linked && <small id="survey-employee-code-hint">You can enter a different Employee ID.</small>}
        </div>
        {field('phone', 'Contact number', { type: 'tel', required: false, maxLength: 32, placeholder: 'e.g. +91 98XXX XXXXX' })}
        {!telecaller && field('joiningDate', 'Date of joining', { type: 'date' })}
        <div className={telecaller ? undefined : "agreement-wide"}>{field('email', 'Email ID', { type: 'email', required: false, maxLength: 120, placeholder: 'e.g. name@example.com' })}</div>
        {field('guardianName', 'Father’s / Guardian’s Name', { required: false, maxLength: 100 })}
        {field('dateOfBirth', 'Date of Birth', { type: 'date', required: false })}
        {!telecaller && field('alternatePhone', 'Alternate contact number', { type: 'tel', required: false, maxLength: 32 })}
        <label className="agreement-wide">Residential address<textarea rows={2} maxLength={240}
          placeholder={telecaller ? 'House no., street and locality' : 'House no., locality, district and PIN'} value={fields.address}
          onChange={event => change('address', event.currentTarget.value)}/></label>
        {telecaller && <div className="agreement-wide">
          {field('residentialLocality', 'City / District, State, PIN Code', { required: false, maxLength: 120, placeholder: 'e.g. Srinagar, Jammu & Kashmir, 190001' })}
        </div>}
        {!telecaller && <>
          {field('residentialCity', 'City / District', { required: false, maxLength: 100 })}
          {field('residentialState', 'Residential State', { required: false, maxLength: 100 })}
          {field('residentialPin', 'PIN Code', { required: false, maxLength: 12 })}
        </>}
        <div className="agreement-wide survey-designation">
          <div className="survey-field-heading">
            <label htmlFor="survey-designation">Role / Designation</label>
            {!telecaller && <div className="survey-role-presets" role="group" aria-label="Role presets">
              {surveyRoles.map(role => <button type="button" className="button" aria-pressed={fields.position === role}
                key={role} onClick={() => change('position', role)}>{role}</button>)}
            </div>}
          </div>
          <input id="survey-designation" required maxLength={70} placeholder={telecaller ? telecallerRole : "e.g. Field Enumerator"} value={fields.position}
            onChange={event => change('position', event.currentTarget.value)}/>
        </div>
        {field('engagementType', 'Engagement Type', { maxLength: 90 })}
        {field(telecaller ? 'assignedLocation' : 'area', assignedSurveyLocationLabel, {
          maxLength: 110, required: !telecaller, placeholder: telecaller ? 'Required before issuing the letter' : 'e.g. Lal Chowk, Srinagar',
        })}
        {!telecaller && <>
          {field('assignedState', 'Assigned State', { required: false, maxLength: 100 })}
          {field('assignedDistrict', 'Assigned District', { required: false, maxLength: 100 })}
          {field('reportingAuthority', 'Reporting Authority', { required: false, maxLength: 120, placeholder: 'Assigned Team Leader / Field Coordinator' })}
          {field('initialReviewPeriod', 'Initial Review Period', { required: false, maxLength: 120, placeholder: 'As communicated in the project allocation' })}
        </>}
        <div className={`agreement-card survey-subpanel agreement-wide${telecaller ? ' survey-telecaller-pay' : ''}`}>
          {telecaller && field('projectStartDate', 'Project start date', { type: 'date', required: false })}
          {field('startDate', telecaller ? 'Confirmed onboarding date' : 'Project start date', { type: 'date' })}
          {telecaller
            ? field('stipend', 'Monthly salary (INR)', { type: 'number', placeholder: 'e.g. 15000' })
            : fields.startDate && <small>{surveyValidity(fields.startDate)}</small>}
          {telecaller && <small>Enter the official start date after the two-day training. Salary starts on that date.</small>}
        </div>
        {!telecaller && <div className="agreement-card survey-subpanel agreement-wide">
          <h3>Salary / Stipend</h3>
          <div className="survey-letter-fields">
            {field('stipend', fields.paymentBasis === 'Monthly Salary' ? 'Monthly salary (INR)' : 'Amount (INR)', { type: 'number', placeholder: 'e.g. 12000' })}
            <div className="portal-select-field"><span>Payment basis</span>
              <PortalSelect label="Payment basis" value={fields.paymentBasis} onChange={value => change('paymentBasis', value as FieldSurveyInput['paymentBasis'])}>
                {surveyPaymentBases.map(basis => <option key={basis}>{basis}</option>)}
              </PortalSelect>
            </div>
          </div>
        </div>}
        {!telecaller && <section className="agreement-card survey-subpanel agreement-wide" aria-labelledby="field-facility-title">
          <h3 id="field-facility-title">Field Facilities &amp; Allowances</h3>
          <div className="survey-letter-fields">
            {([
              ['accommodation', 'Accommodation'], ['accommodationCost', 'Accommodation Cost'],
              ['food', 'Food'], ['foodArrangement', 'Food Arrangement'],
              ['localTransportation', 'Local Transportation'], ['intercityTravel', 'Intercity / Project Travel'],
              ['travelPayment', 'Travel Booking & Payment'],
            ] as const).map(([key, label]) => <div className="portal-select-field" key={key}>
              <span>{label}</span>
              <PortalSelect label={label} value={fields[key] ?? ''} onChange={value =>
                change(key, fieldFacilityChoices[key].find(option => option === value))}>
                <option value="">Not specified</option>
                {fieldFacilityChoices[key].map(option => <option key={option}>{option}</option>)}
              </PortalSelect>
            </div>)}
            {field('otherAllowance', 'Other Allowance', { required: false, maxLength: 120 })}
            {field('otherBenefits', 'Other Approved Benefits', { required: false, maxLength: 160 })}
            {field('facilityRemarks', 'Facility Remarks', { required: false, maxLength: 240 })}
            <div className="agreement-wide">{field('reportingAddress', 'Accommodation / Reporting Address', { required: false, maxLength: 240 })}</div>
          </div>
        </section>}
      </fieldset>
      {loadingEmployee && <p role="status">Loading employee details…</p>}
      {(formError || previewError) && <p className="error" role="alert">{formError || previewError}</p>}
      <div className="actions survey-form-actions">
        <button className="button primary" disabled={busy || loadingEmployee || codeOccupied || checkingCode || referenceOccupied || checkingReference || invalidReference || !previewUrl}><FileText size={16} aria-hidden="true"/>{busy ? 'Saving…' : 'Save & Preview Letter'}</button>
        <button className="button" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
    <section className="event-letter-preview survey-preview" aria-labelledby="survey-pdf-preview-title">
      <div className="panel-title"><h2 id="survey-pdf-preview-title">A4 letter preview</h2>
        {previewUrl && <div className="actions">
          <a className="button" href={previewUrl} target="_blank" rel="noopener"><Printer size={16}/> Open to print</a>
          <a className="button" href={previewUrl} download={((reference ?? '').replace(/[^a-z0-9-]/gi, '-') || 'AH-' + module) + '-draft.pdf'}><Download size={16}/> Download draft</a>
        </div>}
      </div>
      {pdf ? <ScrollablePdfPreview title={telecaller ? "Political Survey Telecaller A4 preview" : "Field Election Survey Letter A4 preview"} blob={pdf.blob}/>
        : !previewError && <div className="survey-preview-empty"><FileText size={23} aria-hidden="true"/>
          <p role="status">{valid ? 'Preparing the A4 preview…' : 'Fill in the required fields to see the PDF.'}</p>
        </div>}
    </section>
  </div>;
}
