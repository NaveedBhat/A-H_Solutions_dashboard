import { PortalSelect } from './PortalSelect';
import { FileText, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { businessDate, compensationSummary, employeeSchema, engagementPayLabels, formatMoney, type DirectoryEmployee, type Employee } from '../shared/domain';

const money = (amount: FormDataEntryValue | null) => {
  const [whole, decimal = ''] = String(amount || 0).split('.');
  return Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
};

export function EmployeeForm({ employee, onSave, onCancel, canDraftOffer, offerOnly = false, projects, selectedProjectId, onProjectChange, addProjectHref, loadEmployeeCode, checkEmployeeCode }: {
  employee?: DirectoryEmployee;
  onSave: (employee: Omit<Employee, 'id'>, openOffer: boolean, issueDate: string) => Promise<void>;
  canDraftOffer?: boolean;
  offerOnly?: boolean;
  projects?: { id: string; label: string }[];
  selectedProjectId?: string;
  onProjectChange?: (id: string) => void;
  addProjectHref?: string;
  loadEmployeeCode?: () => Promise<{ code: string }>;
  checkEmployeeCode?: (code: string, exclude?: string) => Promise<{ occupied: boolean }>;
  onCancel: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const editing = Boolean(employee) && !offerOnly;
  const linkedOffer = offerOnly && Boolean(employee);
  useEffect(() => {
    if (editing) {
      form.current?.focus({ preventScroll: true });
      form.current?.scrollIntoView({ block: 'start' });
    }
  }, [editing]);
  const originalEngagement = offerOnly ? undefined : employee?.manualEngagementPay ?? employee?.engagementPay;
  const [model, setModel] = useState<string>(originalEngagement?.model ?? employee?.compensation.model ?? 'fixed');
  const [engagementAmount, setEngagementAmount] = useState(originalEngagement ? String(originalEngagement.amount / 100) : '');
  const [engagementTarget, setEngagementTarget] = useState(originalEngagement?.target?.toString() ?? '');
  const engagementModel = !offerOnly && Object.hasOwn(engagementPayLabels, model) ? model as keyof typeof engagementPayLabels : undefined;
  const targetEngagement = engagementModel === 'target-linked'
    || (engagementModel === 'retainer' && Boolean(originalEngagement?.target));
  const createOffer = canDraftOffer && !engagementModel;
  const current = employee?.compensation;
  const [baseAmount, setBaseAmount] = useState(current && (!offerOnly || compensationSummary(current).monthlyTotal > 0) ? String(current.base / 100) : '');
  const [incentiveAmount, setIncentiveAmount] = useState(current?.model === 'target' ? String(current.incentive / 100) : '0');
  const [target, setTarget] = useState(current?.model === 'target' ? String(current.monthlyTarget) : '');
  const [housing, setHousing] = useState(current?.model === 'fixed' ? String(current.housing / 100) : '0');
  const [allowances, setAllowances] = useState(current?.model === 'fixed' ? String(current.allowances / 100) : '0');
  const isFixed = model === 'fixed';
  const base = money(baseAmount);
  const monthlyTarget = Number(target);
  const pay = compensationSummary(isFixed
    ? { model: 'fixed', base, housing: money(housing), allowances: money(allowances) }
    : { model: 'target', base, incentive: money(incentiveAmount), monthlyTarget });
  const hasTarget = Number.isInteger(monthlyTarget) && monthlyTarget > 0;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [codeInput, setCodeInput] = useState(employee?.code);
  const [suggestedCode, setSuggestedCode] = useState('');
  const [codeCheck, setCodeCheck] = useState<{ code: string; occupied: boolean }>();
  const employeeId = employee?.id;
  const code = codeInput?.toUpperCase() ?? '';
  const codeToCheck = checkEmployeeCode && code !== employee?.code.toUpperCase() && /^[A-Z0-9][A-Z0-9_-]{0,79}$/.test(code) ? code : '';
  const checkingCode = Boolean(codeToCheck && codeToCheck !== codeCheck?.code);
  const codeOccupied = Boolean(codeToCheck && codeToCheck === codeCheck?.code && codeCheck.occupied);

  useEffect(() => {
    if (employeeId || !loadEmployeeCode) return;
    let active = true;
    void loadEmployeeCode().then(({ code }) => { if (active) setSuggestedCode(code); }).catch(() => {});
    return () => { active = false; };
  }, [employeeId, loadEmployeeCode]);

  useEffect(() => {
    if (!codeToCheck || !checkEmployeeCode) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkEmployeeCode(codeToCheck, employeeId)
        .then(({ occupied }) => { if (active) setCodeCheck({ code: codeToCheck, occupied }); })
        .catch(() => { if (active) setCodeCheck({ code: codeToCheck, occupied: false }); });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [codeToCheck, checkEmployeeCode, employeeId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (codeOccupied || checkingCode) return;
    const data = new FormData(event.currentTarget);
    const fields = Object.fromEntries(data);
    for (const key of ['phone', 'email', 'dateOfBirth', 'emergencyContact']) {
      fields[key] = String(fields[key] ?? '').trim();
    }
    const project = projects?.find(item => item.id === selectedProjectId);
    if (project) fields.projectId = project.id;
    const base = money(data.get('base'));
    const compensation = engagementModel
      ? { model: 'fixed', base: 0, housing: 0, allowances: 0 }
      : model === 'fixed'
      ? { model, base, housing: money(data.get('housing')), allowances: money(data.get('allowances')) }
      : { model, base, incentive: money(data.get('incentive')), monthlyTarget: Number(data.get('monthlyTarget')) };
    setPending(true);
    setError('');
    try {
      const openOffer = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'offer';
      const changedEngagement = originalEngagement?.model !== engagementModel
        || originalEngagement?.amount !== money(engagementAmount)
        || (targetEngagement && originalEngagement?.target !== Number(engagementTarget));
      const manualEngagementPay = engagementModel && (employee?.manualEngagementPay || changedEngagement)
        ? { model: engagementModel, amount: money(engagementAmount),
          ...(targetEngagement ? { target: Number(engagementTarget) } : {}) }
        : undefined;
      await onSave(employeeSchema.parse({ ...fields, manualEngagementPay, code: fields.code, project: offerOnly ? fields.project : employee?.project ?? project?.label ?? fields.project ?? "Unassigned", status: fields.status ?? 'Active', compensation }), openOffer, String(data.get('issueDate') ?? businessDate()));
    } catch (failure) {
      setError(failure instanceof Error && failure.name !== 'ZodError' ? failure.message : 'Check the employee ID, dates, and compensation amounts.');
    } finally { setPending(false); }
  }
  return <form ref={form} tabIndex={editing ? -1 : undefined} className="record-form employee-form" onSubmit={submit}>
    {!offerOnly && <header className="employee-form-header">
      <div><h2>{employee ? 'Edit employee' : 'New Employee Onboarding'}</h2>
      <p>{employee ? 'Update contact, employment, and compensation details.' : createOffer ? 'Saving an active employee creates an offer letter draft.' : 'Enter employee details and compensation.'}</p></div>
      <button className="icon-button" type="button" aria-label="Close employee form" disabled={pending} onClick={onCancel}><X size={18}/></button>
    </header>}
    <div className="form-grid">
      <div className="portal-select-field">
        <label htmlFor="employee-form-code">Employee ID</label>
        <input id="employee-form-code" required name="code" placeholder="AH-EMP-001" maxLength={80} readOnly={linkedOffer}
          pattern={'[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,79}'} value={codeInput ?? suggestedCode}
          onChange={event => { setError(''); setCodeInput(event.currentTarget.value); }}
          onBlur={() => { if (!employee && codeInput === '') setCodeInput(undefined); }}
          aria-invalid={codeOccupied || undefined} aria-describedby={codeOccupied ? 'employee-form-code-error' : undefined}/>
        {codeOccupied && <small id="employee-form-code-error" className="survey-code-error" role="alert">This Employee ID is already in use. Enter a different ID.</small>}
      </div>
      <label>Full name<input required name="name" placeholder="Employee full legal name" defaultValue={employee?.name} maxLength={120}/></label>
      <label>Phone number<input name="phone" placeholder="10-digit mobile number" type="tel" defaultValue={employee?.phone} maxLength={32}/></label>
      <label>Email<input name="email" placeholder="employee@example.com" type="email" defaultValue={employee?.email} maxLength={254}/></label>
      <label>Date of birth<input name="dateOfBirth" type="date" defaultValue={employee?.dateOfBirth} max={businessDate()}/></label>
      <label>Emergency contact number<input name="emergencyContact" placeholder="Guardian / emergency mobile" type="tel" defaultValue={employee?.emergencyContact} maxLength={32}/></label>
      <label>Joining date<input required type="date" name="joiningDate" defaultValue={employee?.joiningDate ?? businessDate()}/></label>
      {(createOffer || offerOnly) && <label>Offer issue date<input type="date" name="issueDate" required defaultValue={businessDate()}/></label>}
      {([
        ['department', 'Department', 'e.g. Field Operations'],
        ['title', 'Position / Designation', 'e.g. Field Sales Executive'],
        ['location', 'Location', 'e.g. Srinagar, J&K'],
        ['manager', 'Reporting manager', 'Manager’s full name'],
      ] as const).map(([name, label, placeholder]) =>
        <label key={name}>{label}<input required name={name} placeholder={placeholder} defaultValue={employee?.[name]} maxLength={120}/></label>
      )}
      {(!employee || offerOnly) && !projects && <label>Assigned project<input required name="project" placeholder="e.g. JioFiber" maxLength={120} defaultValue={employee?.project}/></label>}
      {projects && <div className="employee-project-field">
        <div className="employee-project-label">
          <label htmlFor="onboarding-project">Assign project</label>
          {addProjectHref && <a className="table-link" href={addProjectHref}>+ Add Project</a>}
        </div>
        <PortalSelect label="Assigned project" id="onboarding-project" value={selectedProjectId ?? ''} onChange={value => onProjectChange?.(value)}>
          <option value="">Unassigned</option>
          {projects.map(project => <option key={project.id} value={project.id}>{project.label}</option>)}
        </PortalSelect>
      </div>}
      {!offerOnly && <div className="portal-select-field"><span>Employment status</span><PortalSelect label="Employment status" name="status" defaultValue={employee?.status ?? 'Active'}>{employeeSchema.shape.status.options.map(status => <option key={status}>{status}</option>)}</PortalSelect></div>}
      <div className="portal-select-field"><span>Compensation model</span><PortalSelect label="Compensation model" value={model} onChange={value => setModel(value)}>
          <option value="fixed">On-Roll (Fixed Salary)</option>
          <option value="target">Target-Based</option>
          {!offerOnly && Object.entries(engagementPayLabels).filter(([value]) => value !== 'retainer' || originalEngagement?.model === 'retainer')
              .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </PortalSelect></div>
    </div>
    {engagementModel ? <section className="employee-compensation" aria-labelledby="employee-compensation-title">
      <header className="employee-compensation-header"><h3 id="employee-compensation-title">{engagementPayLabels[engagementModel]}</h3></header>
      <div className="employee-compensation-grid">
        <label>{targetEngagement ? 'Monthly pay at target (INR)' : engagementPayLabels[engagementModel] + ' (INR)'}
          <input type="number" value={engagementAmount} onChange={event => setEngagementAmount(event.target.value)}
            required min=".01" max="1000000000" step=".01" placeholder="e.g. 20000"/>
        </label>
        {targetEngagement && <label>{engagementModel === 'retainer' ? 'Monthly target' : 'Monthly activation target'}
          <input type="number" value={engagementTarget} onChange={event => setEngagementTarget(event.target.value)}
            required min="1" max="100000" step="1" placeholder="e.g. 390"/>
        </label>}
      </div>
    </section> : <section className="employee-compensation" aria-labelledby="employee-compensation-title">
      <header className="employee-compensation-header">
        <div>
          <h3 id="employee-compensation-title">{isFixed ? 'On-Roll (Fixed Salary) Breakdown' : 'Target-Based Salary, Incentive & Probation'}</h3>
          <p>{isFixed
            ? 'Monthly gross updates as you enter salary and allowances.'
            : 'Enter the monthly activation target to see how pay changes during the one-month probation.'}</p>
        </div>
        <div className="employee-compensation-total">
          <span>{isFixed ? 'Total monthly gross' : 'At 100% target'}</span>
          <output>₹{formatMoney(pay.monthlyTotal)}</output>
        </div>
      </header>
      <div className="employee-compensation-grid">
        <label>{isFixed ? 'Base salary (INR)' : 'Monthly base salary (INR)'}
          <input required name="base" placeholder="e.g. 12000" value={baseAmount} onChange={event => setBaseAmount(event.target.value)} type="number" min="0" max="1000000000" step="0.01"/>
        </label>
        {isFixed ? <>
          <label>Housing allowance / HRA (INR)
            <input key="housing" name="housing" placeholder="e.g. 2000" type="number" min="0" max="1000000000" step="0.01" value={housing} onChange={event => setHousing(event.target.value)}/>
          </label>
          <label>Other allowances (INR)
            <input key="allowances" name="allowances" placeholder="e.g. 1000" type="number" min="0" max="1000000000" step="0.01" value={allowances} onChange={event => setAllowances(event.target.value)}/>
          </label>
        </> : <>
          <label>Monthly incentive (INR)
            <input key="incentive" name="incentive" placeholder="e.g. 5000" required type="number" min="0" max="1000000000" step="0.01" value={incentiveAmount} onChange={event => setIncentiveAmount(event.target.value)}/>
          </label>
          <label>Monthly target
            <input key="monthlyTarget" name="monthlyTarget" placeholder="e.g. 25" value={target} onChange={event => setTarget(event.target.value)} required type="number" min="1" max="100000" step="1"/>
          </label>
        </>}
      </div>
      {!isFixed && <dl className="employee-compensation-grid employee-pay-scenarios" aria-label="Target-based compensation preview">
        <div>
          <dt>100% target{hasTarget && ` · ${monthlyTarget} activations`}</dt>
          <dd>Full base salary plus incentive (₹{formatMoney(pay.monthlyTotal)}).</dd>
        </div>
        <div>
          <dt>80% probation rule{hasTarget && ` · ${pay.probationTarget} activations`}</dt>
          <dd>Full base salary (₹{formatMoney(base)}) during probation, without incentive.</dd>
        </div>
        <div>
          <dt>Below 80%{hasTarget && ` · fewer than ${pay.probationTarget} activations`}</dt>
          <dd>Proportional salary adjustment during probation.</dd>
        </div>
      </dl>}
    </section>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="actions"><button type="button" className="button" disabled={pending} onClick={onCancel}>Cancel</button>
      <button className={createOffer ? 'button' : 'button primary'} disabled={pending || checkingCode || codeOccupied}>{offerOnly ? 'Save & preview' : 'Save employee'}</button>
      {createOffer && <button className="button primary" value="offer" disabled={pending || checkingCode || codeOccupied}><FileText size={16}/> Save &amp; View Offer Letters</button>}
    </div>
  </form>;
}
