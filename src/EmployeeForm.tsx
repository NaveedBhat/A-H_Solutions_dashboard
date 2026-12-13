import { PortalSelect } from './PortalSelect';
import { FileText, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { businessDate, compensationSummary, employeeSchema, formatMoney, type Employee } from '../shared/domain';

const money = (amount: FormDataEntryValue | null) => {
  const [whole, decimal = ''] = String(amount || 0).split('.');
  return Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
};

export function EmployeeForm({ employee, onSave, onCancel, canDraftOffer, projects, selectedProjectId, onProjectChange, addProjectHref }: {
  employee?: Employee;
  onSave: (employee: Omit<Employee, 'id'>, openOffer: boolean, issueDate: string) => Promise<void>;
  canDraftOffer?: boolean;
  projects?: { id: string; label: string }[];
  selectedProjectId?: string;
  onProjectChange?: (id: string) => void;
  addProjectHref?: string;
  onCancel: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const editing = Boolean(employee);
  useEffect(() => {
    if (editing) {
      form.current?.focus({ preventScroll: true });
      form.current?.scrollIntoView({ block: 'start' });
    }
  }, [editing]);
  const [model, setModel] = useState<string>(employee?.compensation.model ?? 'fixed');
  const current = employee?.compensation;
  const [baseAmount, setBaseAmount] = useState(current ? String(current.base / 100) : '');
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
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fields = Object.fromEntries(data);
    for (const key of ['phone', 'email', 'dateOfBirth', 'emergencyContact']) {
      fields[key] = String(fields[key] ?? '').trim();
    }
    const project = projects?.find(item => item.id === selectedProjectId);
    if (project) fields.projectId = project.id;
    const base = money(data.get('base'));
    const compensation = model === 'fixed'
      ? { model, base, housing: money(data.get('housing')), allowances: money(data.get('allowances')) }
      : { model, base, incentive: money(data.get('incentive')), monthlyTarget: Number(data.get('monthlyTarget')) };
    setPending(true);
    setError('');
    try {
      const openOffer = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'offer';
      await onSave(employeeSchema.parse({ ...fields, code: employee?.code ?? fields.code, project: employee?.project ?? project?.label ?? fields.project ?? "Unassigned", status: fields.status ?? 'Active', compensation }), openOffer, String(data.get('issueDate') ?? businessDate()));
    } catch (failure) {
      setError(failure instanceof Error && failure.name !== 'ZodError' ? failure.message : 'Check the employee ID, dates, and compensation amounts.');
    } finally { setPending(false); }
  }
  return <form ref={form} tabIndex={editing ? -1 : undefined} className="record-form employee-form" onSubmit={submit}>
    <header className="employee-form-header">
      <div><h2>{employee ? 'Edit employee' : 'New Employee Onboarding'}</h2>
      <p>{employee ? 'Update contact, employment, and compensation details.' : canDraftOffer ? 'Saving an active employee creates an offer letter draft.' : 'Enter employee details and compensation.'}</p></div>
      <button className="icon-button" type="button" aria-label="Close employee form" disabled={pending} onClick={onCancel}><X size={18}/></button>
    </header>
    <div className="form-grid">
      {!employee && <label>Employee ID<input required name="code" placeholder="AH-EMP-001" maxLength={80} pattern={'[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,79}'}/></label>}
      <label>Full name<input required name="name" placeholder="Employee full legal name" defaultValue={employee?.name} maxLength={120}/></label>
      <label>Phone number<input name="phone" placeholder="10-digit mobile number" type="tel" defaultValue={employee?.phone} maxLength={32}/></label>
      <label>Email<input name="email" placeholder="employee@example.com" type="email" defaultValue={employee?.email} maxLength={254}/></label>
      <label>Date of birth<input name="dateOfBirth" type="date" defaultValue={employee?.dateOfBirth} max={businessDate()}/></label>
      <label>Emergency contact number<input name="emergencyContact" placeholder="Guardian / emergency mobile" type="tel" defaultValue={employee?.emergencyContact} maxLength={32}/></label>
      <label>Joining date<input required type="date" name="joiningDate" defaultValue={employee?.joiningDate ?? businessDate()}/></label>
      {canDraftOffer && <label>Offer issue date<input type="date" name="issueDate" required defaultValue={businessDate()}/></label>}
      {([
        ['department', 'Department', 'e.g. Field Operations'],
        ['title', 'Position / Designation', 'e.g. Field Sales Executive'],
        ['location', 'Location', 'e.g. Srinagar, J&K'],
        ['manager', 'Reporting manager', 'Manager’s full name'],
      ] as const).map(([name, label, placeholder]) =>
        <label key={name}>{label}<input required name={name} placeholder={placeholder} defaultValue={employee?.[name]} maxLength={120}/></label>
      )}
      {!employee && !projects && <label>Assigned project<input required name="project" placeholder="e.g. JioFiber" maxLength={120}/></label>}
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
      <div className="portal-select-field"><span>Employment status</span><PortalSelect label="Employment status" name="status" defaultValue={employee?.status ?? 'Active'}>{employeeSchema.shape.status.options.map(status => <option key={status}>{status}</option>)}</PortalSelect></div>
      <div className="portal-select-field"><span>Compensation model</span><PortalSelect label="Compensation model" value={model} onChange={value => setModel(value)}>
          <option value="fixed">On-Roll (Fixed Salary)</option>
          <option value="target">Target-Based</option>
        </PortalSelect></div>
    </div>
    <section className="employee-compensation" aria-labelledby="employee-compensation-title">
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
    </section>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="actions"><button type="button" className="button" disabled={pending} onClick={onCancel}>Cancel</button>
      <button className={canDraftOffer ? 'button' : 'button primary'} disabled={pending}>Save employee</button>
      {canDraftOffer && <button className="button primary" value="offer" disabled={pending}><FileText size={16}/> Save &amp; View Offer Letters</button>}
    </div>
  </form>;
}
