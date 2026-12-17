import { PortalSelect } from './PortalSelect';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CircleCheck, FilePenLine, Scale, ShieldCheck } from 'lucide-react';
import { businessDate } from '../shared/domain';
import { allGovernmentProjectsId, allGovernmentProjectsLabel, governmentAgreementRole, jioFiberRetainerRole, jioFiberRetainerDesignation, jioFiberRetainerWorkMode, agreementParticulars, agreementRoles, bloodGroups, type AgreementParticulars, type AgreementRole as Role, type DesignationTemplate, type DesignationTemplateInput, type ModuleRecord } from '../shared/modules';
import { AgreementCompensation, collectCompensation, compensationDefaults, compensationTemplates } from './AgreementCompensation';
import { DesignationTemplateDialog } from './DesignationTemplateDialog';
import type { ModuleOptions } from './ModuleForm';

export type AgreementEmployee = { particulars: AgreementParticulars; projectId?: string };
const technicalDefaults = {
  designation: 'Software Engineer', department: 'IT',
  technicalScope: 'Company Websites, Web Apps & Internal Dashboards',
};

function withTechnicalDefaults(person: AgreementParticulars): AgreementParticulars {
  return { ...person, designation: person.designation || technicalDefaults.designation,
    department: person.department || technicalDefaults.department,
    technicalScope: person.technicalScope || technicalDefaults.technicalScope };
}

export function AgreementForm({ existing, options, busy, loadEmployee, createDesignation, onSave, onCancel, governmentOnly = false }: {
  governmentOnly?: boolean; existing?: ModuleRecord<'agreements'>; options: ModuleOptions; busy: boolean;
  loadEmployee: (id: string) => Promise<AgreementEmployee>;
  createDesignation: (input: DesignationTemplateInput) => Promise<DesignationTemplate>;
  onSave: (fields: Record<string, unknown>, revisionReason?: string) => void; onCancel: () => void;
}) {
  const input = existing?.input;
  const revising = existing?.state === 'issued';
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (existing) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'center' });
    }
  }, [existing]);
  const [designations, setDesignations] = useState(options.designations ?? []);
  const [addingDesignation, setAddingDesignation] = useState(false);
  const choices: Array<Pick<DesignationTemplate, 'id' | 'name' | 'position'> & { compensation?: DesignationTemplate['compensation'] }> = [
    ...agreementRoles.map(position => ({ id: position, name: position, position, compensation: undefined })),
    ...designations,
  ];
  const initialChoice = choices.find(choice => choice.name === (input?.customDesignation ?? input?.position) && choice.position === input?.position);
  const legacyDesignation = input?.customDesignation && !initialChoice ? {
    id: 'draft-designation', name: input.customDesignation, position: input.position, compensation: undefined,
  } : undefined;
  if (legacyDesignation) choices.push(legacyDesignation);
  const [choiceId, setChoiceId] = useState(initialChoice?.id ?? legacyDesignation?.id ?? (governmentOnly ? governmentAgreementRole : agreementRoles[0]));
  const choice = choices.find(item => item.id === choiceId)!;
  const role = choice.position;
  const [employeeId, setEmployeeId] = useState(input?.employeeId ?? '');
  const [particulars, setParticulars] = useState(() => {
    if (input?.particulars) return input.particulars;
    const person = { ...agreementParticulars(existing?.employee), joiningDate: existing?.employee?.joiningDate ?? businessDate() };
    return input?.position === 'Full Stack Web Developer' ? withTechnicalDefaults(person) : person;
  });
  const [projectId, setProjectId] = useState(input?.projectId ?? (governmentOnly ? allGovernmentProjectsId : ''));
  const [amounts, setAmounts] = useState<Record<string, Record<string, string>>>(() => input
    ? { [choiceId]: compensationDefaults(role, input) } : {});
  const [agreementReference, setAgreementReference] = useState(input?.agreementReference ?? '');
  const [loadingEmployee, setLoadingEmployee] = useState(false);
  const [employeeError, setEmployeeError] = useState('');
  const government = role === 'Operation Head (Government Projects)';
  const developer = role === 'Full Stack Web Developer';
  const retainership = role === jioFiberRetainerRole;
  const retainerProject = options.projects.find(project => project.module !== 'government' && /jio\s*fiber.*telecall/i.test(project.label));
  const projects = options.projects.filter(project => (project.module === 'government') === government);
  const selectedProject = projects.some(project => project.id === projectId) ? projectId : governmentOnly ? allGovernmentProjectsId : '';
  const currentAmounts = amounts[choiceId] ?? compensationDefaults(role, choice.compensation);

  function selectChoice(id: string, position: Role) {
    setChoiceId(id);
    if (position === 'Full Stack Web Developer') setParticulars(withTechnicalDefaults);
    if (position === jioFiberRetainerRole) {
      setAgreementReference(previous => previous || `AHS/JF/RET/${businessDate().slice(0, 4)}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`);
      if (retainerProject) setProjectId(retainerProject.id);
    }
  }

  async function autofill(id: string) {
    setEmployeeError('');
    if (!id) {
      setEmployeeId('');
      const person = { ...agreementParticulars(), joiningDate: businessDate() };
      setParticulars(developer ? withTechnicalDefaults(person) : person);
      return;
    }
    setLoadingEmployee(true);
    try {
      const employee = await loadEmployee(id);
      setEmployeeId(id);
      const person = employee.particulars;
      setParticulars(developer ? withTechnicalDefaults(person) : person);
      setProjectId((retainership ? retainerProject?.id : undefined) ?? employee.projectId ?? '');
    } catch (failure) {
      setEmployeeError((failure as Error).message);
    } finally {
      setLoadingEmployee(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loadingEmployee || busy) return;
    const data = new FormData(event.currentTarget);
    onSave({
      ...collectCompensation(role, currentAmounts), employeeId: employeeId || undefined, projectId: selectedProject, date: data.get('date'), position: role,
      particulars: developer || existing ? particulars : { ...particulars, designation: '', department: '', dateOfBirth: '', technicalScope: '' },
      customDesignation: choice.name === role ? undefined : choice.name,
      agreementReference: retainership ? agreementReference : undefined,
    }, revising ? String(data.get('revisionReason') ?? '').trim() : undefined);
  }

  function detail(key: keyof AgreementParticulars, label: string, settings: { type?: string; placeholder?: string; required?: boolean; maxLength?: number } = {}) {
    return <label>{label}<input type={settings.type ?? 'text'} placeholder={settings.placeholder} required={settings.required}
      maxLength={settings.maxLength ?? 120} pattern={key === 'code' ? '[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,79}' : undefined}
      value={particulars[key]} onChange={event => setParticulars(current => ({ ...current, [key]: event.target.value }))}/></label>;
  }

  return <>
    <form className={governmentOnly ? "record-form agreement-form government-agreement-form" : "record-form agreement-form"} onSubmit={submit}>
      <h2 ref={heading} tabIndex={-1}>{existing ? `Edit agreement · ${existing.title}` : governmentOnly ? 'New Government Projects Agreement' : 'New Employee Agreement'}</h2>
      {revising && <p className="form-hint">Saving creates a revision draft for review and approval.</p>}
      <div className="portal-select-field agreement-card"><span>Auto-fill from existing employee (optional)</span><PortalSelect label="Employee" value={employeeId} disabled={Boolean(existing) || loadingEmployee || busy} onChange={value => void autofill(value)}>
          <option value="">— Enter details manually —</option>
          {employeeId && !options.employees.some(employee => employee.id === employeeId) && <option value={employeeId}>{particulars.name} · {particulars.code}</option>}
          {options.employees.map(employee => <option key={employee.id} value={employee.id}>{employee.label}</option>)}
        </PortalSelect></div>
      {loadingEmployee && <p className="form-hint" role="status">Loading employee details…</p>}
      {employeeError && <p className="error" role="alert">{employeeError}</p>}
      {governmentOnly ? <section className="payslip-net"><div><strong>Government Projects Terms</strong><small>Fixed 35% net profit share across all government projects. No probation. Covers manpower planning, cost and resource estimates, hiring, and team management.</small></div></section> : <><fieldset className="agreement-role-picker" disabled={loadingEmployee}>
        <legend>Role / Designation Template</legend>
        <div>{choices.map(item => <label key={item.id} className={item.position === jioFiberRetainerRole ? 'agreement-wide' : undefined}>
          <input type="radio" name="designation-template" value={item.id} checked={choiceId === item.id}
            onChange={() => selectChoice(item.id, item.position)}/>
          <span><strong>{item.name}</strong><small>{compensationTemplates[item.position].description}</small></span>
        </label>)}</div>
      </fieldset>
      <div className="actions">
        <button type="button" className="button" disabled={busy || loadingEmployee} onClick={() => setAddingDesignation(true)}>+ Add a designation</button>
      </div>
      </>}
      <div className="agreement-particulars">
        {detail('name', 'Employee Full Name', { placeholder: 'e.g. Tariq Ahmad', required: true })}
        {detail('code', retainership ? 'Employee ID (optional)' : 'Employee ID', { placeholder: 'e.g. AH-EMP-0102', required: !retainership, maxLength: 80 })}
        {retainership && <label>Agreement reference<input value={agreementReference} onChange={event => setAgreementReference(event.target.value)}
          required maxLength={80} pattern="[A-Za-z0-9][A-Za-z0-9\/._\-]*" /></label>}
        {detail('joiningDate', 'Joining Date', { type: 'date', required: true })}
        <label>Issue Date<input type="date" name="date" defaultValue={input?.date ?? businessDate()} required/></label>
        {detail('phone', 'Phone Number', { type: 'tel', placeholder: '+91 98XXXXXXXX', maxLength: 32 })}
        {detail('email', 'Email ID', { type: 'email', placeholder: 'name@example.com', maxLength: 254 })}
        <label className="agreement-wide">Complete Residential / Permanent Address
          <textarea rows={2} placeholder="House No., Street, Locality, City / District, State, PIN Code" maxLength={400}
            value={particulars.address} onChange={event => setParticulars(current => ({ ...current, address: event.target.value }))}/>
        </label>
        {detail('emergencyContactName', 'Emergency Contact Name', { placeholder: 'Parent / Spouse Name' })}
        {detail('emergencyContactNumber', 'Emergency Contact Number', { type: 'tel', placeholder: '+91 97XXXXXXXX', maxLength: 32 })}
        <div className="portal-select-field"><span>Blood Group</span><PortalSelect label="Blood Group" value={particulars.bloodGroup} onChange={value =>
          setParticulars(current => ({ ...current, bloodGroup: value as AgreementParticulars['bloodGroup'] }))}>
          <option value="">Select blood group (optional)</option>{bloodGroups.map(group => <option key={group}>{group}</option>)}
        </PortalSelect></div>
        <div className="portal-select-field"><span>Assigned Project</span><PortalSelect label="Assigned Project" value={selectedProject} required onChange={value => setProjectId(value)}>
          {governmentOnly ? <option value={allGovernmentProjectsId}>{allGovernmentProjectsLabel}</option> : <option value="">Select project</option>}{projects.map(project => <option key={project.id} value={project.id}>{project.label}</option>)}
        </PortalSelect></div>
        {retainership && <><label>Designation<input value={choice.name === role ? jioFiberRetainerDesignation : choice.name} readOnly/></label>
          <label>Work mode<input value={jioFiberRetainerWorkMode} readOnly/></label></>}
        {governmentOnly && <label className="agreement-wide">Role / Designation<input readOnly value={governmentAgreementRole}/></label>}
        {(!governmentOnly && !retainership && (developer || Boolean(existing && (particulars.dateOfBirth || particulars.designation || particulars.department || particulars.technicalScope)))) && <>
          <div className="form-grid agreement-wide">
            {detail('dateOfBirth', 'Date of Birth (DOB)', { type: 'date' })}
            {detail('designation', 'Designation', { placeholder: 'Software Engineer' })}
            {detail('department', 'Department', { placeholder: 'IT' })}
          </div>
          <div className="agreement-wide">{detail('technicalScope', 'Assigned Technical Scope / Project', {
            placeholder: 'Company Websites, Web Apps & Internal Dashboards', maxLength: 250,
          })}</div>
        </>}
      </div>
      <AgreementCompensation role={role} amounts={currentAmounts} changeAmount={(key, value) =>
        setAmounts(previous => ({ ...previous, [choiceId]: { ...currentAmounts, [key]: value } }))}/>
      <section className="agreement-card agreement-clauses" aria-labelledby="agreement-clauses">
        <h3 id="agreement-clauses"><Scale size={18} aria-hidden="true"/> Included Clauses & Legal Framework</h3>
        <ul>
          <li><CircleCheck size={17} aria-hidden="true"/> <span><strong>Six-point company policy.</strong> Confidentiality, data security, code of conduct and legal process, work discipline, financial integrity, and breach handling.</span></li>
          <li><ShieldCheck size={17} aria-hidden="true"/> <span><strong>Agreement PDF.</strong> Includes the company registration number, employee particulars, acceptance, and signature space.</span></li>
        </ul>
      </section>
      {revising && <label>Reason for revision<input name="revisionReason" required maxLength={500}/></label>}
      <div className="actions"><button className="button primary" disabled={busy || loadingEmployee}><FilePenLine size={17} aria-hidden="true"/> {busy ? 'Saving…' : revising ? 'Save & Preview Revision' : 'Save & Preview Agreement'}</button>
        {(!governmentOnly || existing) && <button type="button" className="button" disabled={busy} onClick={onCancel}>Cancel</button>}</div>
    </form>
    {addingDesignation && <DesignationTemplateDialog initialRole={role} create={createDesignation}
      onCancel={() => setAddingDesignation(false)} onSaved={template => {
        setDesignations(previous => [...previous, template]);
        selectChoice(template.id, template.position);
        setAddingDesignation(false);
      }}/>}
  </>;
}
