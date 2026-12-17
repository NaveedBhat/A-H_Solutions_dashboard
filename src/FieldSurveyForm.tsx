import { ScrollablePdfPreview, type PdfPreviewSource } from './ScrollablePdfPreview';
import { Download, FileText, Printer, RotateCw } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { businessDate } from '../shared/domain';
import { fieldSurveySchema, surveyPaymentBases, surveyRoles, surveyValidity, telecallerRole, telecallerSchema, type SurveyLetterModule, type TelecallerInput, type FieldSurveyInput } from '../shared/fieldSurvey';
import type { ModuleRecord } from '../shared/modules';
import type { AgreementEmployee } from './AgreementForm';
import type { ModuleOptions } from './ModuleForm';
import { buildPdf } from './pdfClient';
import { PortalSelect } from './PortalSelect';

type FormFields = Omit<FieldSurveyInput, 'stipend'> & { stipend: string };
const referenceFor = (date: string, prefix: string) => 'AHS/' + prefix + '/' + date.slice(0, 4) + '-' + crypto.randomUUID().slice(0, 8).toUpperCase();

export function FieldSurveyForm({ module, existing, options, busy, loadEmployee, onSave, onCancel }: {
  module: SurveyLetterModule; existing?: ModuleRecord<SurveyLetterModule>; options: ModuleOptions; busy: boolean;
  loadEmployee: (id: string) => Promise<AgreementEmployee>;
  onSave: (fields: FieldSurveyInput | TelecallerInput) => void; onCancel: () => void;
}) {
  const telecaller = module === 'political-survey-telecaller';
  const prefix = telecaller ? 'PST' : 'FS';
  const schema = telecaller ? telecallerSchema : fieldSurveySchema;
  const [fields, setFields] = useState<FormFields>(() => {
    const date = businessDate();
    if (existing) return { joiningDate: date, area: '', paymentBasis: surveyPaymentBases[0],
      ...existing.input, stipend: String(existing.input.stipend / 100) };
    return { title: '', phone: '', email: '', address: '', area: '', date, joiningDate: date, startDate: date,
      position: telecaller ? telecallerRole : surveyRoles[0], reference: referenceFor(date, prefix), stipend: '', paymentBasis: surveyPaymentBases[0] };
  });
  const [loadingEmployee, setLoadingEmployee] = useState(false);
  const [formError, setFormError] = useState('');
  const [preview, setPreview] = useState<{ fields: FormFields; pdf?: PdfPreviewSource; error?: string }>();
  const result = schema.safeParse({ ...fields, stipend: Math.round(Number(fields.stipend) * 100) });
  const valid = result.success;
  const referenceError = !result.success && result.error.issues.some(issue => issue.path[0] === 'reference')
    ? 'Enter a reference using letters, numbers, slashes, periods, underscores or hyphens.'
    : undefined;
  const pdf = preview?.fields === fields ? preview.pdf : undefined;
  const previewUrl = pdf?.url;
  const previewError = preview?.fields === fields ? preview.error : undefined;

  useEffect(() => {
    const parsed = schema.safeParse({ ...fields, stipend: Math.round(Number(fields.stipend) * 100) });
    if (!parsed.success) return;
    const now = new Date().toISOString();
    const record: ModuleRecord<SurveyLetterModule> = {
      id: existing?.id ?? 'preview', input: parsed.data, title: parsed.data.title, module, state: 'draft',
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
          setPreview({ fields, pdf: { url, blob } });
        }
      } catch (error) {
        if (active) setPreview({ fields, error: (error as Error).message });
      }
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      if (url) URL.revokeObjectURL(url);
    };
  }, [fields, existing?.id, existing?.createdAt, module, schema]);

  function change<K extends keyof FormFields>(key: K, value: FormFields[K]) {
    setFormError('');
    setFields(previous => ({ ...previous, [key]: value }));
  }

  async function autofill(id: string) {
    if (!id) {
      change('employeeId', undefined);
      return;
    }
    setLoadingEmployee(true);
    setFormError('');
    try {
      const { particulars } = await loadEmployee(id);
      setFields(previous => ({ ...previous, employeeId: id, title: particulars.name, phone: particulars.phone,
        email: particulars.email, address: particulars.address, joiningDate: particulars.joiningDate || previous.joiningDate }));
    } catch (error) {
      setFormError((error as Error).message);
    } finally {
      setLoadingEmployee(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (result.success && previewUrl) onSave(result.data);
    else if (!result.success) setFormError('Check the required details and enter a positive amount.');
  }

  function field(key: Exclude<keyof FormFields, 'employeeId' | 'paymentBasis'>, label: string, options: {
    type?: string; required?: boolean; maxLength?: number; placeholder?: string;
  } = {}) {
    const { type = 'text', required = true, maxLength, placeholder } = options;
    return <label>{label}<input type={type} required={required} maxLength={maxLength} placeholder={placeholder}
      value={fields[key]} min={key === 'stipend' ? '0.01' : undefined} max={key === 'stipend' ? '1000000' : undefined}
      step={key === 'stipend' ? '0.01' : undefined} onChange={event => change(key, event.currentTarget.value)}/></label>;
  }

  return <div className="survey-letter-editor">
    <form className="record-form agreement-form survey-letter-form" onSubmit={submit}>
      <h2>{existing ? 'Edit' : 'New'} {telecaller ? 'telecaller letter' : 'engagement letter'}</h2>
      <fieldset className="survey-letter-fields" disabled={busy || loadingEmployee}>
        {!existing && <div className="portal-select-field survey-autofill agreement-wide"><span>Quick-fill from existing employee <small>(optional)</small></span>
          <PortalSelect label="Quick-fill from existing employee" value={fields.employeeId ?? ''} onChange={id => void autofill(id)}>
            <option value="">Enter details manually</option>
            {options.employees.map(employee => <option key={employee.id} value={employee.id}>{employee.label}</option>)}
          </PortalSelect>
        </div>}
        <div className="survey-reference">
          <div className="survey-field-heading">
            <label htmlFor="survey-reference">Reference number</label>
            <button type="button" className="button survey-regenerate" aria-label="Generate a new reference number"
              onClick={() => change('reference', referenceFor(fields.date || businessDate(), prefix))}><RotateCw size={13} aria-hidden="true"/> New</button>
          </div>
          <input id="survey-reference" required maxLength={48} placeholder={`e.g. AHS/${prefix}/2026-0123`} value={fields.reference}
            aria-invalid={referenceError ? true : undefined} aria-describedby={referenceError ? 'survey-reference-error' : undefined}
            onChange={event => change('reference', event.currentTarget.value)}/>
          {referenceError && <small id="survey-reference-error" className="survey-field-error">{referenceError}</small>}
        </div>
        {field('date', 'Issue date', { type: 'date' })}
        <div className="agreement-wide">{field('title', 'Full name', { maxLength: 100, placeholder: 'e.g. Amina Dar' })}</div>
        {field('phone', 'Contact number', { type: 'tel', required: false, maxLength: 32, placeholder: 'e.g. +91 98XXX XXXXX' })}
        {!telecaller && field('joiningDate', 'Date of joining', { type: 'date' })}
        <div className={telecaller ? undefined : "agreement-wide"}>{field('email', 'Email ID', { type: 'email', required: false, maxLength: 120, placeholder: 'e.g. name@example.com' })}</div>
        <label className="agreement-wide">Residential address<textarea rows={2} maxLength={240} placeholder="House no., locality, district and PIN" value={fields.address}
          onChange={event => change('address', event.currentTarget.value)}/></label>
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
        {!telecaller && <div className="agreement-wide">{field('area', 'Assigned Constituency / Survey Area', { maxLength: 110, placeholder: 'e.g. Lal Chowk, Srinagar' })}</div>}
        <div className={`agreement-card survey-subpanel agreement-wide${telecaller ? ' survey-telecaller-pay' : ''}`}>
          {field('startDate', telecaller ? 'Start date' : 'Project start date', { type: 'date' })}
          {telecaller
            ? field('stipend', 'Monthly salary (INR)', { type: 'number', placeholder: 'e.g. 12000' })
            : fields.startDate && <small>{surveyValidity(fields.startDate)}</small>}
          {telecaller && <small>Engagement ends when the project is complete.</small>}
        </div>
        {!telecaller && <div className="agreement-card survey-subpanel agreement-wide">
          <h3>Salary / Stipend</h3>
          <div className="survey-letter-fields">
            {field('stipend', 'Amount (INR)', { type: 'number', placeholder: 'e.g. 12000' })}
            <div className="portal-select-field"><span>Payment basis</span>
              <PortalSelect label="Payment basis" value={fields.paymentBasis} onChange={value => change('paymentBasis', value as FieldSurveyInput['paymentBasis'])}>
                {surveyPaymentBases.map(basis => <option key={basis}>{basis}</option>)}
              </PortalSelect>
            </div>
          </div>
        </div>}
      </fieldset>
      {loadingEmployee && <p role="status">Loading employee details…</p>}
      {(formError || previewError) && <p className="error" role="alert">{formError || previewError}</p>}
      <div className="actions survey-form-actions">
        <button className="button primary" disabled={busy || loadingEmployee || !previewUrl}><FileText size={16} aria-hidden="true"/>{busy ? 'Saving…' : 'Save & Preview Letter'}</button>
        <button className="button" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
    <section className="event-letter-preview survey-preview" aria-labelledby="survey-pdf-preview-title">
      <div className="panel-title"><h2 id="survey-pdf-preview-title">One-page A4 preview</h2>
        {previewUrl && <div className="actions">
          <a className="button" href={previewUrl} target="_blank" rel="noopener"><Printer size={16}/> Open to print</a>
          <a className="button" href={previewUrl} download={(fields.reference.replace(/[^a-z0-9-]/gi, '-') || 'AH-' + module) + '-draft.pdf'}><Download size={16}/> Download draft</a>
        </div>}
      </div>
      {pdf ? <ScrollablePdfPreview title={telecaller ? "Political Survey Telecaller A4 preview" : "Field Election Survey Letter A4 preview"} blob={pdf.blob}/>
        : !previewError && <div className="survey-preview-empty"><FileText size={23} aria-hidden="true"/>
          <p role="status">{valid ? 'Preparing the A4 preview…' : 'Fill in the required fields to see the PDF.'}</p>
        </div>}
    </section>
  </div>;
}
