import { PortalSuggestions } from './PortalSuggestions';
import { PortalSelect } from './PortalSelect';
import { EmployeeDropdown } from './EmployeeDropdown';
import { Award, Plus, Receipt, UserRound } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { businessDate, formatMoney, type Employee } from '../shared/domain';
import { attendanceBreakIssue, attendanceElapsedMinutes, attendanceStatuses, attendanceTimeIssue, calculatePay, formatWorkedHours, moduleSchemas } from '../shared/modules';
import type { DesignationTemplate, DesignationTemplateInput, ModuleKey, ModuleRecord } from '../shared/modules';
import { isSurveyLetterModule, type SurveyLetterModule } from '../shared/fieldSurvey';
import { FieldSurveyForm } from './FieldSurveyForm';
import { AgreementForm, type AgreementEmployee } from './AgreementForm';
import { initialField, moduleCatalog, type Field } from './moduleCatalog';

type Choice = { manager?: string; compensation?: Employee['compensation']; joiningDate?: string; title?: string; project?: string; id: string; label: string; code?: string; projectId?: string; module?: ModuleKey; territory?: string };
export type ModuleOptions = { projects: Choice[]; employees: Choice[]; designations?: DesignationTemplate[] };
const noChoices = { projects: [], employees: [] };

function ModuleEmployeeSuggestions({ field, employeeId, employees, onChange }: {
  field: string; employeeId: string; employees: Choice[]; onChange: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const value = employees.find(item => item.id === employeeId)?.label ?? query;
  const choices = employees.filter(item => item.label.toLowerCase().includes(value.trim().toLowerCase())).map(item => item.label);
  return <>
    <input type="hidden" name={field} value={employeeId}/>
    <PortalSuggestions label="Search employee by name or code" placeholder="Type a name or code" value={value}
      valid={Boolean(employeeId)} choices={choices} onChange={text => {
        setQuery(text);
        onChange(employees.find(item => item.label === text)?.id ?? '');
      }}/>
  </>;
}

function parseField(field: Field, data: FormData) {
  const value = data.get(field.key);
  if (field.type === 'money' || field.type === 'percent') {
    const [whole, decimal = ''] = String(value || '0').split('.');
    return Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
  }
  if (field.key === 'presentHalfDays') return Number(value) * 2;
  if (field.type === 'number') return Number(value);
  return String(value ?? '');
}

type Benchmark = { target: number; completed: number; notes: string };

export type AttendanceClockStatus = {
  record?: ModuleRecord<'attendance'>;
};

type AttendanceClock = {
  load: (employeeId: string, date: string) => Promise<AttendanceClockStatus>;
  open: (record: ModuleRecord<'attendance'>) => void;
};

type ModuleFormProps = {
  attendanceClock?: AttendanceClock;
  loadBenchmark?: (employeeId: string, period: string) => Promise<Benchmark | null>;
  directAttendanceEdit?: boolean;
  governmentOnly?: boolean; jioFiberOffer?: boolean; module: ModuleKey; existing?: ModuleRecord; options?: ModuleOptions; busy: boolean;
  onSave: (fields: Record<string, unknown>) => void; onCancel: () => void;
  loadSurveyReference?: (year?: string) => Promise<{ reference?: string; employeeCode: string }>;
  checkSurveyReference?: (reference: string, exclude?: string, source?: string) => Promise<{ occupied: boolean }>;
  checkSurveyEmployeeCode?: (code: string) => Promise<{ occupied: boolean }>;
  loadAgreementReference?: (year: string) => Promise<{ reference: string }>;
  checkAgreementReference?: (reference: string, exclude?: string, source?: string) => Promise<{ occupied: boolean }>;
  loadAgreementEmployeeCode?: () => Promise<{ code: string }>;
  checkAgreementEmployeeCode?: (code: string) => Promise<{ occupied: boolean }>;
  loadEmployee?: (id: string) => Promise<AgreementEmployee>;
  createDesignation?: (input: DesignationTemplateInput) => Promise<DesignationTemplate>;
};

export function ModuleForm({ module, existing, options = noChoices, busy, onSave, onCancel, loadEmployee, loadSurveyReference, checkSurveyReference, checkSurveyEmployeeCode, loadAgreementReference, checkAgreementReference, loadAgreementEmployeeCode, checkAgreementEmployeeCode, createDesignation, governmentOnly, jioFiberOffer, loadBenchmark, attendanceClock, directAttendanceEdit = false }: ModuleFormProps) {
  if (module === 'agreements' && loadEmployee && createDesignation) return <AgreementForm existing={existing as ModuleRecord<'agreements'> | undefined}
    governmentOnly={governmentOnly} jioFiberOffer={jioFiberOffer} options={options} busy={busy} loadEmployee={loadEmployee} loadReference={loadAgreementReference} checkReference={checkAgreementReference} loadEmployeeCode={loadAgreementEmployeeCode} checkEmployeeCode={checkAgreementEmployeeCode} createDesignation={createDesignation} onSave={onSave} onCancel={onCancel}/>;
  if (isSurveyLetterModule(module) && loadEmployee && loadSurveyReference && checkSurveyReference && checkSurveyEmployeeCode) return <FieldSurveyForm module={module}
    existing={existing as ModuleRecord<SurveyLetterModule> | undefined} options={options} busy={busy} onSave={onSave} onCancel={onCancel} loadEmployee={loadEmployee} loadReference={loadSurveyReference} checkEmployeeCode={checkSurveyEmployeeCode} checkReference={checkSurveyReference}/>;
  if (module === 'payslips') return <PayslipForm existing={existing} options={options} busy={busy} onSave={onSave} onCancel={onCancel}/>;
  if (module === 'credentials') return <CredentialsForm options={options} busy={busy} onSave={onSave}/>;
  if (module === 'attendance') return <AttendanceForm existing={existing as ModuleRecord<'attendance'> | undefined}
    clock={attendanceClock} directEdit={directAttendanceEdit} options={options} busy={busy} onSave={onSave} onCancel={onCancel}/>;
  if (module === 'performance') return <PerformanceForm existing={existing as ModuleRecord<'performance'> | undefined} options={options} busy={busy} onSave={onSave} onCancel={onCancel} loadBenchmark={loadBenchmark}/>;
  if (module === 'experience') return <ExperienceForm existing={existing} options={options} busy={busy} onSave={onSave} onCancel={onCancel}/>;
  return <StandardForm module={module} existing={existing} options={options} busy={busy} onSave={onSave} onCancel={onCancel}/>;
}

const experienceDate = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const remarksPlaceholder = 'During their tenure with A&H Solutions, they demonstrated commendable professionalism, dedication, and integrity in discharging all assigned duties.';

function ExperienceForm({ existing, options = noChoices, busy, onSave, onCancel }: Omit<ModuleFormProps, 'module'>) {
  const input = existing?.input as ModuleRecord<'experience'>['input'] | undefined;
  const [employeeId, setEmployeeId] = useState(input?.employeeId ?? '');
  const employee = existing?.employee ?? options.employees.find(item => item.id === employeeId);
  const joiningDate = employee?.joiningDate;

  return <form className="panel record-form experience-form" onSubmit={event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    onSave({ ...data, employeeId });
  }}>
    <h2>{existing ? 'Edit Experience Letter' : 'Issue Experience Letter'}</h2>
    {existing ? <label>Employee<span>{existing.title}</span></label> : <div className="portal-select-field"><span>Employee</span><PortalSelect label="Employee" required value={employeeId} onChange={value => setEmployeeId(value)}>
        <option value="" disabled>Select employee</option>
        {options.employees.map(item => <option key={item.id} value={item.id}>{item.label}{item.title && ' — ' + item.title}</option>)}
      </PortalSelect></div>}
    {employee && <dl className="experience-summary">
      <div><dt>Joining Date</dt><dd>{joiningDate ? experienceDate.format(new Date(joiningDate)) : '—'}</dd></div>
      <div><dt>Project</dt><dd>{employee.project || '—'}</dd></div>
    </dl>}
    <div className="experience-dates">
      <label>Relieving Date<input required type="date" name="endDate" min={joiningDate} defaultValue={input?.endDate}/></label>
      <label>Certificate Issue Date<input required type="date" name="date" defaultValue={input?.date}/></label>
    </div>
    <label>Conduct &amp; Performance Remarks<textarea name="notes" rows={4} maxLength={900} placeholder={remarksPlaceholder} defaultValue={input?.notes}/></label>
    <button className="button primary experience-save" disabled={busy}><Award size={17}/>{busy ? 'Saving…' : 'Save & Preview Experience Letter'}</button>
    {existing && <button type="button" className="button" onClick={onCancel} disabled={busy}>Cancel</button>}
  </form>;
}

function PayslipForm({ existing, options = noChoices, busy, onSave, onCancel }: Omit<ModuleFormProps, 'module'>) {
  const saved = existing?.input as ModuleRecord<'payslips'>['input'] | undefined;
  const [employeeId, setEmployee] = useState(saved?.employeeId ?? '');
  const [period, setPeriod] = useState(saved?.period ?? '');
  const [days, setDays] = useState(saved ? String(saved.workDays) : '');
  const [present, setPresent] = useState(saved ? String(saved.presentHalfDays / 2) : '');
  const [achieved, setAchieved] = useState(saved ? String(saved.achieved / 100) : '');
  const [deductions, setDeductions] = useState(saved ? String(saved.deductions / 100) : '');
  const [source, setSource] = useState(saved?.attendanceSource ?? 'manual');
  const employee = options.employees.find(item => item.id === employeeId);
  const compensation = employee?.compensation ?? existing?.employee?.compensation;
  const target = compensation?.model === 'target';
  const input = { employeeId, period, workDays: Number(days), presentHalfDays: Number(present) * 2,
    achieved: target ? Math.round(Number(achieved) * 100) : 0, deductions: Math.round(Number(deductions) * 100), attendanceSource: source };
  const valid = moduleSchemas.payslips.safeParse({ ...input, notes: 'Preview' });
  const pay = compensation && valid.success && source === 'manual' && present !== '' && (!target || achieved !== '')
    ? calculatePay(valid.data, { compensation }) : null;

  return <form className="panel record-form experience-form payslip-form" onSubmit={event => {
    event.preventDefault();
    onSave({ ...input, notes: String(new FormData(event.currentTarget).get('notes') ?? '') });
  }}>
    <h2>{existing ? 'Edit Monthly Payslip' : 'Generate Monthly Payslip'}</h2>
    {existing ? <label>Employee<span>{existing.title}</span></label> : <div className="portal-select-field"><span>Select Employee</span><PortalSelect label="Employee" required value={employeeId} onChange={value => setEmployee(value)}>
        <option value="" disabled>Select employee</option>
        {options.employees.map(item => <option key={item.id} value={item.id}>{item.label}{item.compensation && (item.compensation.model === 'target' ? ' — Target-Based' : ' — On-Roll')}</option>)}
      </PortalSelect></div>}
    <div className="form-grid">
      <label>Pay Month<span className="payslip-month">
        <input type="month" required value={period} data-empty={!period} onChange={e => setPeriod(e.target.value)}/>
        {!period && <span aria-hidden="true">12/2026</span>}
      </span></label>
      <label>Working Days<input type="number" required min="1" max="31" placeholder="26" value={days} onChange={e => setDays(e.target.value)}/></label>
      <label>Days Present<input type="number" required={source === 'manual'} disabled={source === 'approved'} min="0" max={days || 31} step=".5" placeholder={source === 'approved' ? 'From approved attendance' : '26'} value={source === 'manual' ? present : ''} onChange={e => setPresent(e.target.value)}/></label>
    </div>
    <div className="portal-select-field"><span>Attendance Source</span><PortalSelect label="Attendance Source" value={source} onChange={value => setSource(value === 'approved' ? 'approved' : 'manual')}>
      <option value="manual">Enter days present manually</option><option value="approved">Use approved attendance</option>
    </PortalSelect></div>
    <section className="payslip-calculator">
      <h3>{compensation?.model !== 'fixed' ? 'Target-Based Payout Calculator (80% / 100% Rule)' : 'On-Roll Salary Breakdown'}</h3>
      <div className="form-grid">
        <label>Base Salary (₹)<input readOnly placeholder="Select employee" value={compensation ? compensation.base / 100 : ''}/></label>
        {compensation?.model !== 'fixed' ? <>
          <label>Achieved %<input type="number" required={target} disabled={!compensation} min="0" max="200" step=".01" placeholder="100" value={achieved} onChange={e => setAchieved(e.target.value)}/></label>
          <label>Incentive (₹)<input readOnly placeholder="Select employee" value={compensation ? compensation.incentive / 100 : ''}/></label>
        </> : <>
          <label>HRA (₹)<input readOnly value={compensation.housing / 100}/></label>
          <label>Allowances (₹)<input readOnly value={compensation.allowances / 100}/></label>
        </>}
      </div>
      {compensation?.model !== 'fixed' && <p>100% earns full base and incentive. From 80% to below 100%, full base applies. Below 80%, a target deduction applies. Attendance adjustments apply separately.</p>}
    </section>
    <div className="experience-dates">
      <label>Other Deductions (₹)<input type="number" min="0" max="1000000000" step=".01" placeholder="0" value={deductions} onChange={e => setDeductions(e.target.value)}/></label>
      <label>Deduction / Adjustment Note<input name="notes" placeholder={input.deductions ? 'Describe the deduction' : 'Optional remark'} required={input.deductions > 0} maxLength={900} defaultValue={saved?.notes}/></label>
    </div>
    <div className="payslip-net"><div>Calculated Net Pay<small>{source === 'approved' ? 'Calculated from approved attendance on save' : pay ? 'Deductions: ₹' + formatMoney(pay.deductions) : 'Complete the payroll fields to calculate net pay.'}</small></div>
      <output>{pay ? '₹' + formatMoney(pay.net) : '—'}</output></div>
    <button className="button primary experience-save" disabled={busy}><Receipt size={17}/>{busy ? 'Saving…' : 'Save & Preview Payslip'}</button>
    {existing && <button type="button" className="button" onClick={onCancel} disabled={busy}>Cancel</button>}
  </form>;
}

function CredentialsForm({ options, busy, onSave }: Pick<ModuleFormProps, 'busy' | 'onSave'> & { options: ModuleOptions }) {
  const [position, setPosition] = useState<'Team Leader' | 'Area Sales Manager'>('Team Leader');
  return <form className="panel record-form experience-form credentials-form" onSubmit={event => {
    event.preventDefault();
    onSave({ ...Object.fromEntries(new FormData(event.currentTarget)), position });
  }}>
    <h2>Provision Dashboard Account</h2>
    <fieldset className="reports-role"><legend>Dashboard Role</legend>
      <div className="reports-segment">
        <button type="button" className="button" aria-pressed={position === 'Team Leader'} onClick={() => setPosition('Team Leader')}>Team Leader (TL)</button>
        <button type="button" className="button" aria-pressed={position === 'Area Sales Manager'} onClick={() => setPosition('Area Sales Manager')}>Area Sales Manager (ASM)</button>
      </div>
    </fieldset>
    <label>TL / ASM Full Name<input name="title" required placeholder="e.g. Tariq Ahmad"/></label>
    <div className="portal-select-field"><span>Assign Project Scope</span><PortalSelect label="Assign Project Scope" name="projectId" required defaultValue="">
      <option value="" disabled>Select a project</option>
      {options.projects.map(project => <option key={project.id} value={project.id}>{project.label}{project.territory ? ' · ' + project.territory : ''}</option>)}
    </PortalSelect></div>
    <label>Login Email<input name="email" type="email" required maxLength={250} placeholder="leader.name@gmail.com"/></label>
    <p className="form-hint">The account holder sets their password from the portal sign-in page.</p>
    <button className="button primary experience-save" disabled={busy || !options.projects.length}>
      <Plus size={17}/> {position === 'Team Leader' ? 'Create TL Account' : 'Create ASM Account'}
    </button>
  </form>;
}

function AttendanceForm({ existing, options, busy, onSave, onCancel, directEdit, clock }: Pick<ModuleFormProps, 'busy' | 'onSave' | 'onCancel'> &
  { existing?: ModuleRecord<'attendance'>; options: ModuleOptions; directEdit: boolean; clock?: AttendanceClock }) {
  const [employeeId, setEmployee] = useState(existing?.input.employeeId ?? '');
  const [date, setDate] = useState(existing?.input.date ?? businessDate());
  const [checkOutDate, setCheckOutDate] = useState(existing?.input.checkOutDate ?? '');
  const [checkIn, setCheckIn] = useState(existing?.input.checkIn ?? '');
  const [checkOut, setCheckOut] = useState(existing?.input.checkOut ?? '');
  const [breakValue, setBreakValue] = useState(existing?.input.unpaidBreakMinutes?.toString() ?? '');
  const [attendance, setAttendance] = useState(existing?.input.attendance ?? 'Present');
  const [reason, setReason] = useState('');
  const unpaidBreakMinutes = breakValue === '' ? undefined : Number(breakValue);
  const times = { checkIn: checkIn || undefined, checkOut: checkOut || undefined,
    checkOutDate: checkOutDate || undefined, unpaidBreakMinutes };
  const employee = options.employees.find(item => item.id === employeeId);
  const project = options.projects.find(item => item.id === employee?.projectId);
  const projectId = existing?.input.projectId ?? project?.id;
  const [clockState, setClockState] = useState<{ key: string; snapshot?: AttendanceClockStatus; error?: string }>();
  const clockSelection = !existing && projectId ? employeeId : '';
  const lookupKey = clockSelection + ':' + date;
  const currentClock = clockState?.key === lookupKey ? clockState : undefined;
  const snapshot = currentClock?.snapshot;
  const recorded = snapshot?.record;
  const sourceTimes = recorded?.input ?? existing?.input;
  const displayTimes = { date, ...times, officeWindow: sourceTimes?.officeWindow, checkInDate: sourceTimes?.checkInDate };
  const elapsed = attendanceElapsedMinutes(displayTimes);
  const invalidTimes = Boolean((checkOut || checkOutDate) && elapsed === undefined);
  const invalidBreak = (unpaidBreakMinutes ?? 0) > (elapsed ?? 0);
  const checking = Boolean(clock && clockSelection && date && !currentClock);
  const locked = Boolean(recorded || checking || currentClock?.error && !snapshot);

  useEffect(() => {
    if (!clock || !clockSelection || !date) return;
    let active = true;
    void clock.load(clockSelection, date).then(snapshot => {
      if (!active) return;
      setClockState({ key: lookupKey, snapshot });
      const input = snapshot.record?.input;
      setCheckIn(input?.checkIn ?? '');
      setCheckOut(input?.checkOut ?? '');
      setCheckOutDate(input?.checkOutDate ?? '');
      setBreakValue(input?.unpaidBreakMinutes?.toString() ?? '');
      setAttendance(input?.attendance ?? 'Present');
    }).catch((error: Error) => {
      if (active) setClockState({ key: lookupKey, error: error.message });
    });
    return () => { active = false; };
  }, [clock, clockSelection, date, lookupKey]);

  function changeSelection(nextEmployee: string, nextDate: string) {
    setClockState(undefined);
    setEmployee(nextEmployee);
    setDate(nextDate);
    setCheckIn('');
    setCheckOut('');
    setCheckOutDate('');
    setBreakValue('');
    setAttendance('Present');
    setReason('');
  }

  return <form className="panel record-form experience-form attendance-form" onSubmit={event => {
    event.preventDefault();
    if (!employeeId || !projectId || invalidTimes || invalidBreak || locked) return;
    const data = new FormData(event.currentTarget);
    if (directEdit && existing) {
      onSave({ ...times, attendance, updatedAt: existing.updatedAt });
      return;
    }
    onSave({ employeeId, projectId, date,
      ...times, attendance, notes: data.get('notes') });
  }}>
    <h2>{directEdit ? 'Edit Attendance' : existing ? 'Request Attendance Correction' : 'Record an exception'}</h2>
    {existing ? <label>Employee<input readOnly value={existing.title}/></label> :
      <EmployeeDropdown label="Employee" placeholder="Select employee" placeholderIcon={UserRound}
        value={employeeId} onChange={id => changeSelection(id, date)}
        options={options.employees.filter(item => options.projects.some(candidate => candidate.id === item.projectId))
          .map(item => ({ value: item.id, label: item.label, icon: UserRound }))}/>}
    {(employee || existing) && <dl className="experience-summary">
      <div><dt>Project</dt><dd>{existing?.projectTitle ?? project?.label ?? '—'}</dd></div>
      <div><dt>Reporting Manager</dt><dd>{existing?.attendanceEmployee?.manager || employee?.manager || '—'}</dd></div>
    </dl>}
    {checking && <p role="status">Loading attendance…</p>}
    {currentClock?.error && <p className="error" role="alert">{currentClock.error}</p>}
    {recorded && <div className="attendance-existing-record">
      <p role="status">{recorded.attendanceClockOpen ? 'This shift is still open. Recorded check-in is shown below.' : 'Recorded times are shown below.'}</p>
      {clock && <button type="button" className="button" onClick={() => clock.open(recorded)}>View attendance record</button>}
    </div>}
    <div className="experience-dates attendance-times">
      <label>Check-In Date<input name="date" type="date" required readOnly={Boolean(existing)} value={date}
        onChange={event => changeSelection(employeeId, event.target.value)}/></label>
      <label>Check-In Time<input name="checkIn" type="time" readOnly={locked} value={checkIn} onChange={event => setCheckIn(event.target.value)}/></label>
      <label>Check-Out Date<input name="checkOutDate" type="date" readOnly={locked} min={date} value={checkOutDate || (checkOut ? date : '')}
        onChange={event => setCheckOutDate(event.target.value)}/></label>
      <label>Check-Out Time<input name="checkOut" type="time" readOnly={locked} value={checkOut} onChange={event => {
        setCheckOut(event.target.value);
        if (!event.target.value) setCheckOutDate('');
      }} aria-invalid={invalidTimes} aria-describedby={invalidTimes ? 'attendance-time-error' : undefined}/></label>
    </div>
    {!recorded && invalidTimes && <p id="attendance-time-error" className="error" role="alert">{attendanceTimeIssue}</p>}
    <div className="attendance-work-summary">
      <label>Unpaid Break (Minutes)<input type="number" name="unpaidBreakMinutes" min="0" max={elapsed ?? 0}
        step="1" placeholder="0" readOnly={locked} value={breakValue} onChange={event => setBreakValue(event.target.value)}
        aria-invalid={invalidBreak} aria-describedby={invalidBreak ? 'attendance-break-error' : undefined}/></label>
      <div className="attendance-hours"><span id="attendance-hours-label">Hours Worked</span>
        <output aria-labelledby="attendance-hours-label">{formatWorkedHours(displayTimes)}</output></div>
    </div>
    {!recorded && invalidBreak && <p id="attendance-break-error" className="error" role="alert">{attendanceBreakIssue}</p>}
    <EmployeeDropdown label="Attendance Status" value={attendance} disabled={locked}
      onChange={setAttendance} options={attendanceStatuses.map(status => ({ value: status, label: status }))}/>
    {!directEdit && !recorded && <label>{existing ? 'Reason for Correction' : 'Reason for manual entry'}<input name="notes" maxLength={900}
      value={reason} onChange={event => setReason(event.target.value)} required pattern={'.*\\S.*'} placeholder={existing ? 'Explain the correction' : 'Example: missed check-in'}/></label>}
    <div className="actions attendance-form-actions">
      {!recorded && <button className="button primary experience-save" disabled={busy || locked || !projectId || invalidTimes || invalidBreak}>
        <Plus size={17}/>{directEdit ? 'Save Attendance' : existing ? 'Request Correction' : 'Log Attendance'}
      </button>}
      <button className="button" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}

export function performanceAchievement(target: number, completed: number) {
  return target > 0 && completed >= 0 ? completed / target * 100 : null;
}

export function performanceThreshold(ratio: number | null) {
  if (ratio === null) return 'Enter target and completed units';
  return ratio >= 80 ? 'Meets 80% Threshold' : 'Below 80% Threshold';
}

export function performancePercentage(ratio: number | null) {
  return ratio === null ? '—' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(ratio) + '%';
}

function PerformanceForm({ existing, options, busy, onSave, onCancel, loadBenchmark }: Pick<ModuleFormProps, 'options' | 'busy' | 'onSave' | 'onCancel' | 'loadBenchmark'> & { existing?: ModuleRecord<'performance'> }) {
  const [employeeId, setEmployee] = useState(existing?.input.employeeId ?? '');
  const [period, setPeriod] = useState(existing?.input.period ?? businessDate().slice(0, 7));
  const [notes, setNotes] = useState(existing?.input.notes ?? '');
  const [lookup, setLookup] = useState<{ key: string; record: Benchmark | null; error?: string }>();
  const selection = !existing && employeeId && period ? employeeId + '/' + period : '';
  const loading = Boolean(selection && loadBenchmark && lookup?.key !== selection);
  const saved = lookup?.key === selection ? lookup.record : null;
  const lookupError = lookup?.key === selection ? lookup.error : undefined;
  const [target, setTarget] = useState(existing ? String(existing.input.target) : '');
  const [completed, setCompleted] = useState(existing ? String(existing.input.completed) : '');
  useEffect(() => {
    if (!selection || !loadBenchmark) return;
    let active = true;
    void loadBenchmark(employeeId, period).then(record => {
      if (!active) return;
      setTarget(record ? String(record.target) : '');
      setCompleted(record ? String(record.completed) : '');
      setNotes(record?.notes ?? '');
      setLookup({ key: selection, record });
    }).catch(error => {
      if (active) setLookup({ key: selection, record: null, error: (error as Error).message });
    });
    return () => { active = false; };
  }, [employeeId, period, selection, loadBenchmark]);

  function resetFields() {
    setLookup(undefined);
    setTarget('');
    setCompleted('');
    setNotes('');
  }
  const employees = options?.employees.filter(employee => options.projects.some(project => project.id === employee.projectId)) ?? [];
  const employee = employees.find(item => item.id === employeeId);
  const project = options?.projects.find(item => item.id === employee?.projectId);
  const ratio = completed === '' ? null : performanceAchievement(Number(target), Number(completed));
  return <form className="panel record-form experience-form performance-form" onSubmit={event => {
    event.preventDefault();
    if (existing) {
      onSave({ target: Number(target), completed: Number(completed), updatedAt: existing.updatedAt });
      return;
    }
    if (!project || loading || saved || lookupError) return;
    const data = new FormData(event.currentTarget);
    onSave({ employeeId, projectId: project.id, period: data.get('period'), target: Number(target), completed: Number(completed), notes: data.get('notes') });
  }}>
    <h2>{existing ? `Edit Performance · ${existing.title}` : 'Log Performance Review'}</h2>
    {existing ? <label>Employee<input readOnly value={existing.title}/></label> : <div className="portal-select-field"><span>Employee</span><PortalSelect label="Employee" required value={employeeId} onChange={value => { resetFields(); setEmployee(value); }}>
      <option value="" disabled>Select employee</option>
      {employees.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
    </PortalSelect></div>}
    <dl className="experience-summary">
      <div><dt>Project</dt><dd>{existing?.projectTitle ?? project?.label ?? '—'}</dd></div>
      <div><dt>Manager</dt><dd>{employee?.manager ?? '—'}</dd></div>
    </dl>
    <label>Review Period (Month)<input type="month" name="period" required readOnly={Boolean(existing)} value={period} onChange={event => { resetFields(); setPeriod(event.target.value); }}/></label>
    <div className="experience-dates">
      <label>Assigned Target<input type="number" min="1" max="1000000" required placeholder="100" readOnly={loading || Boolean(saved)} value={target} onChange={event => setTarget(event.target.value)}/></label>
      <label>Completed Units<input type="number" min="0" max="1000000" required placeholder="85" readOnly={loading || Boolean(saved)} value={completed} onChange={event => setCompleted(event.target.value)}/></label>
    </div>
    <div className="payslip-net"><div>Achievement Ratio<small>{performanceThreshold(ratio)}</small></div><output>{performancePercentage(ratio)}</output></div>
    {lookupError && <p className="error" role="alert">{lookupError}</p>}
    <label>Manager Remarks<textarea name="notes" rows={2} maxLength={900} placeholder="Performance notes..." readOnly={Boolean(existing) || loading || Boolean(saved)} value={notes} onChange={event => setNotes(event.target.value)}/></label>
    <button className="button primary experience-save" disabled={busy || (!existing && (!project || loading || Boolean(saved || lookupError)))}><Plus size={17}/>{busy ? 'Saving…' : loading ? 'Loading performance entry…' : saved ? 'Saved Performance Entry' : existing ? 'Update Performance Entry' : 'Save Performance Entry'}</button>
    {existing && <button className="button performance-cancel" type="button" onClick={onCancel} disabled={busy}>Cancel</button>}
  </form>;
}

function StandardForm({ module, existing, options = noChoices, busy, onSave, onCancel }: ModuleFormProps) {
  const config = moduleCatalog[module];
  const values = existing?.input as Record<string, unknown> | undefined;
  const initialRole = config.fields.find(field => field.key === 'position');
  const [role, setRole] = useState(() => initialRole ? String(initialField(initialRole, values)) : '');
  const [attendanceSource, setAttendanceSource] = useState(String(values?.attendanceSource ?? 'manual'));
  const [employeeId, setEmployee] = useState(String(values?.employeeId ?? ''));
  const correcting = module === 'attendance' && Boolean(existing);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fields = Object.fromEntries(config.fields.map(field => [field.key, parseField(field, data)]));
    onSave(correcting ? { ...fields, employeeId: values?.employeeId, projectId: values?.projectId, date: values?.date } : fields);
  }
  function renderField(field: Field) {
    if (correcting && ['employeeId', 'projectId', 'date'].includes(field.key)) return null;
    const initial = initialField(field, values);
    if (field.key === 'presentHalfDays' && attendanceSource === 'approved') return null;
    if (field.key === 'attendanceSource') return <PortalSelect label={field.label} name={field.key} value={attendanceSource} onChange={value => setAttendanceSource(value)}>
      <option value="manual">Enter days present manually</option><option value="approved">Use approved attendance</option>
    </PortalSelect>;
    if (field.type === 'notes') return <textarea name={field.key} defaultValue={correcting ? '' : initial} rows={3} maxLength={900} required={!field.optional || correcting}/>;
    if (existing && field.type === 'employee') return <><input type="hidden" name={field.key} value={employeeId}/><span>{existing.title}</span></>;
    if (existing && module === 'payslips' && field.key === 'period') return <><input type="hidden" name={field.key} value={initial}/><span>{initial}</span></>;
    if (field.type === 'employee') return <ModuleEmployeeSuggestions
      field={field.key} employeeId={employeeId} employees={options.employees} onChange={setEmployee}/>;
    if (field.type === 'project') {
      const employee = options.employees.find(item => item.id === employeeId);
      const choices = options.projects.filter(item => {
        return !['attendance', 'performance'].includes(module) || !employee || item.id === employee.projectId;
      });
      return <PortalSelect label={field.label} key={role + employeeId} name={field.key} required defaultValue={initial || (choices.length === 1 ? choices[0].id : '')}>
        <option value="">Select project</option>{choices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </PortalSelect>;
    }
    if (field.choices) return <PortalSelect label={field.label} name={field.key} defaultValue={initial} onChange={field.key === 'position' ? value => setRole(value) : undefined}>
      {field.choices.map(choice => <option key={choice}>{choice}</option>)}
    </PortalSelect>;
    const numeric = ['number', 'money', 'percent'].includes(field.type ?? '');
    return <input name={field.key} defaultValue={initial} required={!field.optional} type={numeric ? 'number' : field.key === 'email' ? 'email' : field.type ?? 'text'}
      maxLength={numeric ? undefined : field.key === 'email' ? 250 : 120} min={field.min} max={field.max ?? (numeric ? 1_000_000 : undefined)}
      step={field.key === 'presentHalfDays' ? .5 : field.key === 'multiplier' || ['profitShare', 'fallbackProfitPercent'].includes(field.key) || field.type === 'money' || field.type === 'percent' ? .01 : numeric ? 1 : undefined}/>;
  }

  return <form className="record-form" onSubmit={submit}>
    <h2>{correcting ? 'Request attendance correction' : existing ? (module === 'projects' || module === 'government' ? 'Update project' : 'Edit draft') : config.create}</h2>
    {correcting && <p>{existing?.title} · {String(values?.date)}</p>}
    <div className="form-grid">{config.fields.map(field => {
      const control = renderField(field);
      if (!control) return null;
      const custom = field.type === 'employee' || field.type === 'project' || field.key === 'attendanceSource' || Boolean(field.choices);
      const FieldContainer = custom ? 'div' : 'label';
      return <FieldContainer key={field.key} className={custom ? 'portal-select-field' : undefined}
        style={field.roles && !field.roles.includes(role) ? { display: 'none' } : undefined}>
        <span>{correcting && field.key === 'notes' ? 'Correction reason' : field.label}</span>{control}
      </FieldContainer>;
    })}</div>
    {module === 'payslips' && attendanceSource === 'approved' && <p className="form-hint">Approved Present and Late count as one day. Half Day counts as half a day. Absent and Leave contribute no days present.</p>}
    {(module === 'payslips' || module === 'agreements' || module === 'experience') && <p className="form-hint">You can preview this document before submitting it for approval.</p>}
    <div className="actions"><button className="button primary" disabled={busy}>{busy ? 'Saving…' : correcting ? 'Submit correction' : 'Save record'}</button><button type="button" className="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
  </form>;
}
