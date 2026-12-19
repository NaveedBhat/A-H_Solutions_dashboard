import { PortalSelect } from './PortalSelect';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CircleCheck, FilePenLine, Scale, ShieldCheck } from 'lucide-react';
import { businessDate } from '../shared/domain';
import { allGovernmentProjectsId, allGovernmentProjectsLabel, governmentAgreementRole, pendingAgreementReference, jioFiberRetainerRole, jioFiberRetainerDesignation, jioFiberTeamLeadDesignation, isJioFiberTeamLead, jioFiberRetainerWorkMode, agreementParticulars, agreementRoles, bloodGroups, type AgreementParticulars, type AgreementRole as Role, type DesignationTemplate, type DesignationTemplateInput, type ModuleRecord } from '../shared/modules';
import { AgreementCompensation, collectCompensation, compensationDefaults, compensationTemplates } from './AgreementCompensation';
import { DesignationTemplateDialog } from './DesignationTemplateDialog';
import type { ModuleOptions } from './ModuleForm';
import { jioFiberOfferTitle } from './offerLetterNavigation';

export type AgreementEmployee = { particulars: AgreementParticulars; projectId?: string };
const teamLeadChoice = 'jiofiber-team-lead';
const technicalDefaults = {
  designation: 'Software Engineer', department: 'IT',
  technicalScope: 'Company Websites, Web Apps & Internal Dashboards',
};

function withTechnicalDefaults(person: AgreementParticulars): AgreementParticulars {
  return { ...person, designation: person.designation || technicalDefaults.designation,
    department: person.department || technicalDefaults.department,
    technicalScope: person.technicalScope || technicalDefaults.technicalScope };
}

export function AgreementForm({ existing, options, busy, loadEmployee, loadEmployeeCode, checkEmployeeCode, loadReference, checkReference, createDesignation, onSave, onCancel, governmentOnly = false, jioFiberOffer = false }: {
  governmentOnly?: boolean; jioFiberOffer?: boolean; existing?: ModuleRecord<'agreements'>; options: ModuleOptions; busy: boolean;
  loadEmployee: (id: string) => Promise<AgreementEmployee>;
  loadReference?: (year: string) => Promise<{ reference: string }>;
  checkReference?: (value: string, exclude?: string, source?: string) => Promise<{ occupied: boolean }>;
  loadEmployeeCode?: () => Promise<{ code: string }>;
  checkEmployeeCode?: (code: string) => Promise<{ occupied: boolean }>;
  createDesignation: (input: DesignationTemplateInput) => Promise<DesignationTemplate>;
  onSave: (fields: Record<string, unknown>) => void; onCancel: () => void;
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
    { id: teamLeadChoice, name: jioFiberTeamLeadDesignation, position: jioFiberRetainerRole as Role },
    ...designations.filter(item => item.position !== jioFiberRetainerRole || item.name.toLowerCase() !== jioFiberTeamLeadDesignation.toLowerCase()),
  ].filter(item => (item.position === jioFiberRetainerRole) === jioFiberOffer);
  const initialChoice = choices.find(choice => choice.name === (input?.customDesignation ?? input?.position) && choice.position === input?.position);
  const legacyDesignation = input?.customDesignation && !initialChoice ? {
    id: 'draft-designation', name: input.customDesignation, position: input.position, compensation: undefined,
  } : undefined;
  if (legacyDesignation) choices.push(legacyDesignation);
  const [choiceId, setChoiceId] = useState(initialChoice?.id ?? legacyDesignation?.id ?? (jioFiberOffer ? jioFiberRetainerRole : governmentOnly ? governmentAgreementRole : agreementRoles[0]));
  const choice = choices.find(item => item.id === choiceId)!;
  const role = choice.position;
  const [employeeId, setEmployeeId] = useState(input?.employeeId ?? existing?.employee?.id ?? '');
  const [particulars, setParticulars] = useState(() => {
    if (input?.particulars) return { ...input.particulars, code: existing?.employee?.code ?? input.particulars.code };
    const person = { ...agreementParticulars(existing?.employee), joiningDate: existing?.employee?.joiningDate ?? businessDate() };
    return input?.position === 'Full Stack Web Developer' ? withTechnicalDefaults(person) : person;
  });
  const [projectId, setProjectId] = useState(input?.projectId ?? (governmentOnly ? allGovernmentProjectsId : ''));
  const compensationKey = choiceId === teamLeadChoice ? jioFiberRetainerRole : choiceId;
  const [amounts, setAmounts] = useState<Record<string, Record<string, string>>>(() => input
    ? { [compensationKey]: compensationDefaults(role, input) } : {});
  const [issueDate, setIssueDate] = useState(input?.date ?? businessDate());
  const [referenceInput, setReferenceInput] = useState(input?.agreementReference);
  const [referenceSuggestion, setReferenceSuggestion] = useState<{ year: string; reference: string }>();
  const [referenceCheck, setReferenceCheck] = useState<{ reference: string; occupied: boolean }>();
  const [referenceLookupFailed, setReferenceLookupFailed] = useState(false);
  const [loadingEmployee, setLoadingEmployee] = useState(false);
  const [employeeError, setEmployeeError] = useState('');
  const government = role === 'Operation Head (Government Projects)';
  const developer = role === 'Full Stack Web Developer';
  const retainership = role === jioFiberRetainerRole;
  const projects = options.projects.filter(project => (project.module === 'government') === government);
  const showAllGovernment = government && (governmentOnly || input?.projectId === allGovernmentProjectsId);
  const selectedProject = projects.some(project => project.id === projectId) ? projectId : showAllGovernment ? allGovernmentProjectsId : '';
  const currentAmounts = amounts[compensationKey] ?? compensationDefaults(role, choice.compensation);

  const [codeLookupFailed, setCodeLookupFailed] = useState(false);
  const [codeCheck, setCodeCheck] = useState<{ code: string; occupied: boolean }>();
  const codeToCheck = !employeeId && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(particulars.code)
    ? particulars.code : '';
  const checkingCode = Boolean(checkEmployeeCode && codeToCheck && codeCheck?.code !== codeToCheck);
  const occupiedCode = Boolean(codeToCheck && codeCheck?.code === codeToCheck && codeCheck.occupied);

  useEffect(() => {
    if (employeeId || !loadEmployeeCode) return;
    let active = true;
    setCodeLookupFailed(false);
    void loadEmployeeCode().then(({ code }) => {
      if (active) setParticulars(current => current.code ? current : { ...current, code });
    }).catch(() => { if (active) setCodeLookupFailed(true); });
    return () => { active = false; };
  }, [employeeId, loadEmployeeCode]);

  useEffect(() => {
    if (!codeToCheck || !checkEmployeeCode) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkEmployeeCode(codeToCheck).then(({ occupied }) => {
        if (active) setCodeCheck({ code: codeToCheck, occupied });
      }).catch(() => {
        // The server repeats the identity check during issuance.
        if (active) setCodeCheck({ code: codeToCheck, occupied: false });
      });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [codeToCheck, checkEmployeeCode]);

  const referenceYear = issueDate.slice(0, 4);
  const autoReference = referenceInput === undefined;
  const agreementReference = referenceInput ?? (referenceSuggestion?.year === referenceYear ? referenceSuggestion.reference : '');
  const referenceToCheck = retainership && !autoReference && referenceInput !== input?.agreementReference
    && /^[A-Za-z0-9][A-Za-z0-9/._-]{0,79}$/.test(agreementReference) ? agreementReference : '';
  const checkingReference = Boolean(checkReference && referenceToCheck && referenceCheck?.reference !== referenceToCheck);
  const referenceOccupied = Boolean(referenceToCheck && referenceCheck?.reference === referenceToCheck && referenceCheck.occupied);

  useEffect(() => {
    if (!retainership || !autoReference || !loadReference || !/^\d{4}$/.test(referenceYear)) return;
    let active = true;
    setReferenceLookupFailed(false);
    void loadReference(referenceYear).then(({ reference }) => {
      if (active) setReferenceSuggestion({ year: referenceYear, reference });
    }).catch(() => { if (active) setReferenceLookupFailed(true); });
    return () => { active = false; };
  }, [retainership, autoReference, referenceYear, loadReference]);

  useEffect(() => {
    if (!referenceToCheck || !checkReference) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkReference(referenceToCheck, existing?.id, existing?.replacesId)
        .then(({ occupied }) => { if (active) setReferenceCheck({ reference: referenceToCheck, occupied }); })
        .catch(() => { if (active) setReferenceCheck({ reference: referenceToCheck, occupied: false }); });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [referenceToCheck, checkReference, existing?.id, existing?.replacesId]);

  function selectChoice(id: string, position: Role) {
    setChoiceId(id);
    if (position === 'Full Stack Web Developer') setParticulars(withTechnicalDefaults);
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
      if (!jioFiberOffer) setProjectId(employee.projectId ?? '');
    } catch (failure) {
      setEmployeeError((failure as Error).message);
    } finally {
      setLoadingEmployee(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loadingEmployee || busy || occupiedCode || checkingCode || referenceOccupied || checkingReference) return;
    const data = new FormData(event.currentTarget);
    onSave({
      ...collectCompensation(role, currentAmounts), employeeId: employeeId || undefined, projectId: jioFiberOffer ? input?.projectId : selectedProject, date: data.get('date'), position: role,
      particulars: developer || existing ? particulars : { ...particulars, designation: '', department: '', dateOfBirth: '', technicalScope: '' },
      customDesignation: choice.name === role ? undefined : choice.name,
      agreementReference: retainership ? (!existing && autoReference ? pendingAgreementReference : agreementReference) : undefined,
    });
  }

  function detail(key: keyof AgreementParticulars, label: string, settings: { type?: string; placeholder?: string; required?: boolean; maxLength?: number } = {}) {
    return <label>{label}<input type={settings.type ?? 'text'} placeholder={settings.placeholder} required={settings.required}
      maxLength={settings.maxLength ?? 120} pattern={key === 'code' ? '[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,79}' : undefined}
      readOnly={key === 'code' && Boolean(employeeId)}
      aria-invalid={key === 'code' && occupiedCode ? true : undefined}
      aria-describedby={key === 'code' && occupiedCode ? 'agreement-employee-code-error' : undefined}
      value={particulars[key]} onChange={event => setParticulars(current => ({ ...current, [key]: event.target.value }))}/></label>;
  }

  return <>
    <form className={governmentOnly ? "record-form agreement-form government-agreement-form" : "record-form agreement-form"} onSubmit={submit}>
      <h2 ref={heading} tabIndex={-1}>{existing ? `Edit ${jioFiberOffer ? 'offer letter' : 'agreement'} · ${existing.title}` : jioFiberOffer ? 'New ' + jioFiberOfferTitle : governmentOnly ? 'New Government Projects Agreement' : 'New Employee Agreement'}</h2>
      {revising && <p className="form-hint">Save your changes for approval. The original remains the issued version until the update is issued.</p>}
      <div className="portal-select-field agreement-card"><span>Auto-fill from existing employee (optional)</span><PortalSelect label="Employee" value={employeeId} disabled={Boolean(existing && (existing.state !== 'draft' || existing.replacesId || input?.employeeId)) || loadingEmployee || busy} onChange={value => void autofill(value)}>
          <option value="">— Enter details manually —</option>
          {employeeId && !options.employees.some(employee => employee.id === employeeId) && <option value={employeeId}>{particulars.name} · {particulars.code}</option>}
          {options.employees.map(employee => <option key={employee.id} value={employee.id}>{employee.label}</option>)}
        </PortalSelect></div>
      {loadingEmployee && <p className="form-hint" role="status">Loading employee details…</p>}
      {employeeError && <p className="error" role="alert">{employeeError}</p>}
      {governmentOnly ? <section className="payslip-net"><div><strong>Government Projects Terms</strong><small>Fixed 35% net profit share across all government projects. No probation. Covers manpower planning, cost and resource estimates, hiring, and team management.</small></div></section> : <>{(!jioFiberOffer || choices.length > 1) && <fieldset className="agreement-role-picker" disabled={loadingEmployee}>
        <legend>Role / Designation Template</legend>
        <div>{choices.map(item => <label key={item.id} className={jioFiberOffer && item.id !== jioFiberRetainerRole && item.id !== teamLeadChoice ? 'agreement-wide' : undefined}>
          <input type="radio" name="designation-template" value={item.id} checked={choiceId === item.id}
            onChange={() => selectChoice(item.id, item.position)}/>
          <span><strong>{jioFiberOffer && item.id === jioFiberRetainerRole ? 'JioFiber' : item.name}</strong><small>{item.id === teamLeadChoice ? 'Team performance payout · Work from home' : compensationTemplates[item.position].description}</small></span>
        </label>)}</div>
      </fieldset>}
      <div className="actions">
        <button type="button" className="button" disabled={busy || loadingEmployee} onClick={() => setAddingDesignation(true)}>+ Add a designation</button>
      </div>
      </>}
      <div className="agreement-particulars">
        {detail('name', 'Employee Full Name', { placeholder: 'e.g. Tariq Ahmad', required: true })}
        <div>
          {detail('code', 'Employee ID', { placeholder: 'e.g. AH-EMP-0102', required: true, maxLength: 80 })}
          {occupiedCode && <p className="error" role="alert" id="agreement-employee-code-error">This employee ID is already in use.</p>}
          {!employeeId && !particulars.code && codeLookupFailed &&
            <p className="form-hint">Enter an available employee ID.</p>}
        </div>
        {retainership && <div>
          <label>{jioFiberOffer ? 'Offer reference' : 'Agreement reference'}<input value={agreementReference} onChange={event => setReferenceInput(event.target.value)}
            aria-invalid={referenceOccupied || undefined} aria-describedby={referenceOccupied ? 'agreement-reference-error' : undefined}
            required maxLength={80} pattern="[A-Za-z0-9][A-Za-z0-9\/._\-]*" /></label>
          {referenceOccupied && <p className="error" role="alert" id="agreement-reference-error">This reference number is already in use.</p>}
          {autoReference && referenceLookupFailed && !agreementReference && <p className="form-hint">Enter an available agreement reference.</p>}
        </div>}
        {detail('joiningDate', 'Joining Date', { type: 'date', required: true })}
        <label>Issue Date<input type="date" name="date" value={issueDate} onChange={event => setIssueDate(event.target.value)} required/></label>
        {detail('phone', 'Phone Number', { type: 'tel', placeholder: '+91 98XXXXXXXX', maxLength: 32 })}
        {detail('email', 'Email ID', { type: 'email', placeholder: 'name@example.com', maxLength: 254 })}
        <label className="agreement-wide">Complete Residential / Permanent Address
          <textarea rows={2} placeholder="House No., Street, Locality, City / District, State, PIN Code" maxLength={400}
            value={particulars.address} onChange={event => setParticulars(current => ({ ...current, address: event.target.value }))}/>
        </label>
        {!jioFiberOffer && <>
          {detail('emergencyContactName', 'Emergency Contact Name', { placeholder: 'Parent / Spouse Name' })}
          {detail('emergencyContactNumber', 'Emergency Contact Number', { type: 'tel', placeholder: '+91 97XXXXXXXX', maxLength: 32 })}
        </>}
        <div className="portal-select-field"><span>Blood Group</span><PortalSelect label="Blood Group" value={particulars.bloodGroup} onChange={value =>
          setParticulars(current => ({ ...current, bloodGroup: value as AgreementParticulars['bloodGroup'] }))}>
          <option value="">Select blood group (optional)</option>{bloodGroups.map(group => <option key={group}>{group}</option>)}
        </PortalSelect></div>
        {!jioFiberOffer && <div className="portal-select-field"><span>Assigned Project</span><PortalSelect label="Assigned Project" value={selectedProject} required onChange={value => setProjectId(value)}>
          {showAllGovernment ? <option value={allGovernmentProjectsId}>{allGovernmentProjectsLabel}</option> : <option value="">Select project</option>}{projects.map(project => <option key={project.id} value={project.id}>{project.label}</option>)}
        </PortalSelect></div>}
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
      <AgreementCompensation role={role} teamLead={retainership && isJioFiberTeamLead(choice.name)} amounts={currentAmounts} changeAmount={(key, value) =>
        setAmounts(previous => ({ ...previous, [compensationKey]: { ...currentAmounts, [key]: value } }))}/>
      <section className="agreement-card agreement-clauses" aria-labelledby="agreement-clauses">
        <h3 id="agreement-clauses"><Scale size={18} aria-hidden="true"/> Included Clauses & Legal Framework</h3>
        <ul>
          <li><CircleCheck size={17} aria-hidden="true"/> <span><strong>Six-point company policy.</strong> Confidentiality, data security, code of conduct and legal process, work discipline, financial integrity, and breach handling.</span></li>
          <li><ShieldCheck size={17} aria-hidden="true"/> <span><strong>{jioFiberOffer ? 'Offer letter PDF.' : 'Agreement PDF.'}</strong> Includes the company registration number, employee particulars, acceptance, and signature space.</span></li>
        </ul>
      </section>
      <div className="actions"><button className="button primary" disabled={busy || loadingEmployee || checkingCode || occupiedCode || checkingReference || referenceOccupied}><FilePenLine size={17} aria-hidden="true"/> {busy ? 'Saving…' : revising ? 'Save & Preview Changes' : jioFiberOffer ? 'Save & Preview Letter' : 'Save & Preview Agreement'}</button>
        {(!governmentOnly || existing) && <button type="button" className="button" disabled={busy} onClick={onCancel}>Cancel</button>}</div>
    </form>
    {addingDesignation && <DesignationTemplateDialog initialRole={role} jioFiberOnly={jioFiberOffer} create={createDesignation}
      onCancel={() => setAddingDesignation(false)} onSaved={template => {
        setDesignations(previous => [...previous, template]);
        selectChoice(template.id, template.position);
        setAddingDesignation(false);
      }}/>}
  </>;
}
